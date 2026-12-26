import asyncio
import json
import logging
from collections import defaultdict
from dataclasses import dataclass, field
from typing import Any

from fastapi import WebSocket

from app.config import SUPPORTED_LANGUAGES, get_settings

logger = logging.getLogger(__name__)


@dataclass(eq=False)
class ClientConnection:
    websocket: WebSocket
    match_id: str
    lang: str = "en"
    voice: bool = False
    state: str = "REPLAYING"  # REPLAYING | LIVE
    last_sent_seq: int = 0
    buffer: list[tuple[int, str]] = field(default_factory=list)
    lock: asyncio.Lock = field(default_factory=asyncio.Lock)


class WebSocketHub:
    """Native FastAPI WebSocket Hub with buffered replay and demand-driven lang/voice tracking."""

    def __init__(self) -> None:
        self._rooms: dict[str, set[ClientConnection]] = defaultdict(set)
        self._redis_task: asyncio.Task[None] | None = None
        self._redis: Any = None
        self._instance_id = f"inst-{id(self)}"

    async def start_redis_if_configured(self) -> None:
        settings = get_settings()
        if not settings.redis_url:
            return
        try:
            import redis.asyncio as aioredis

            self._redis = aioredis.from_url(settings.redis_url, decode_responses=True)
            await self._redis.ping()
            self._redis_task = asyncio.create_task(self._redis_subscriber())
            logger.info("Connected Redis Pub/Sub for multi-instance WS fan-out.")
        except Exception as exc:
            logger.warning("Redis Pub/Sub unavailable, running single-node WS hub: %s", exc)
            self._redis = None

    async def stop_redis(self) -> None:
        if self._redis_task:
            self._redis_task.cancel()
            try:
                await self._redis_task
            except asyncio.CancelledError:
                pass
            self._redis_task = None
        if self._redis:
            await self._redis.close()
            self._redis = None

    async def _redis_subscriber(self) -> None:
        pubsub = self._redis.pubsub()
        await pubsub.psubscribe("krikbuzz:ws:*")
        async for msg in pubsub.listen():
            if msg.get("type") != "pmessage":
                continue
            try:
                envelope = json.loads(msg["data"])
                if envelope.get("origin") == self._instance_id:
                    continue
                match_id = envelope["matchId"]
                payload = envelope["payload"]
                await self._broadcast_local(match_id, payload)
            except Exception as exc:
                logger.warning("Redis pubsub error: %s", exc)

    def register(self, ws: WebSocket, match_id: str, since_seq: int) -> ClientConnection:
        conn = ClientConnection(websocket=ws, match_id=match_id, last_sent_seq=max(0, since_seq))
        self._rooms[match_id].add(conn)
        return conn

    def unregister(self, conn: ClientConnection) -> None:
        room = self._rooms.get(conn.match_id)
        if room:
            room.discard(conn)
            if not room:
                self._rooms.pop(conn.match_id, None)

    def update_preferences(self, conn: ClientConnection, lang: str | None = None, voice: bool | None = None) -> None:
        if lang and lang in SUPPORTED_LANGUAGES:
            conn.lang = lang
        if voice is not None:
            conn.voice = bool(voice)

    def active_languages(self, match_id: str) -> dict[str, dict[str, int]]:
        """Return {lang: {'text': count, 'voice': count}} for active viewers."""
        counts: dict[str, dict[str, int]] = {}
        for conn in list(self._rooms.get(match_id, ())):
            entry = counts.setdefault(conn.lang, {"text": 0, "voice": 0})
            entry["text"] += 1
            if conn.voice:
                entry["voice"] += 1
        return counts

    def client_count(self, match_id: str | None = None) -> int:
        if match_id is not None:
            return len(self._rooms.get(match_id, ()))
        return sum(len(room) for room in self._rooms.values())

    async def flush_replay_and_go_live(self, conn: ClientConnection, missed_balls: list[dict[str, Any]]) -> None:
        """Send missed balls strictly in seq ASC order, then flush buffered live balls."""
        async with conn.lock:
            for ball in missed_balls:
                seq = int(ball["seq"])
                if seq <= conn.last_sent_seq:
                    continue
                await conn.websocket.send_text(json.dumps(ball))
                conn.last_sent_seq = seq

            # Flush any live ball frames buffered during DB replay
            conn.buffer.sort(key=lambda item: item[0])
            for seq, serialized in conn.buffer:
                if seq <= conn.last_sent_seq:
                    continue
                await conn.websocket.send_text(serialized)
                conn.last_sent_seq = seq
            conn.buffer.clear()
            conn.state = "LIVE"

    async def broadcast_event(
        self,
        match_id: str,
        payload: dict[str, Any],
        *,
        target_lang: str | None = None,
        seq: int | None = None,
    ) -> None:
        """Pre-serialize once and fan out to all matching sockets (and Redis if configured)."""
        serialized = json.dumps(payload)
        await self._broadcast_local(match_id, serialized, event_type=payload.get("type"), seq=seq, target_lang=target_lang)
        if self._redis is not None and target_lang is None:
            try:
                await self._redis.publish(
                    f"krikbuzz:ws:{match_id}",
                    json.dumps({"origin": self._instance_id, "matchId": match_id, "payload": serialized}),
                )
            except Exception as exc:
                logger.debug("Redis publish failed: %s", exc)

    async def _broadcast_local(
        self,
        match_id: str,
        serialized: str,
        *,
        event_type: str | None = None,
        seq: int | None = None,
        target_lang: str | None = None,
    ) -> None:
        clients = list(self._rooms.get(match_id, ()))
        if not clients:
            return

        is_ball = event_type == "ball" and seq is not None
        stale: list[ClientConnection] = []

        async def _send_one(conn: ClientConnection) -> None:
            if target_lang and conn.lang != target_lang:
                return
            try:
                async with conn.lock:
                    if is_ball and conn.state == "REPLAYING":
                        conn.buffer.append((seq, serialized))
                        return
                    if is_ball and seq <= conn.last_sent_seq:
                        return
                    await conn.websocket.send_text(serialized)
                    if is_ball:
                        conn.last_sent_seq = seq
            except Exception:
                stale.append(conn)

        await asyncio.gather(*(_send_one(c) for c in clients), return_exceptions=True)
        for conn in stale:
            self.unregister(conn)


ws_hub = WebSocketHub()
