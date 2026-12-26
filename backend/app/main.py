import json
import logging
from contextlib import asynccontextmanager
from pathlib import Path
from typing import AsyncGenerator

from fastapi import FastAPI, HTTPException, Query, WebSocket, WebSocketDisconnect
from fastapi.middleware.cors import CORSMiddleware
from fastapi.responses import FileResponse, JSONResponse
from fastapi.staticfiles import StaticFiles

from app.config import get_settings
from app.cricket import serialize_ball
from app.db import db, seed_initial_data
from app.rate_limit import SlidingWindowRateLimiter
from app.routes import admin, ask, auth, chat, matches, predictions, voice
from app.simulator import simulator
from app.ws_hub import ws_hub

ALLOWED_REACTIONS = {"🔥", "6️⃣", "👏", "😱", "🏏", "🎉"}
reaction_rate_limiter = SlidingWindowRateLimiter(max_requests=12, window_seconds=5)

logging.basicConfig(
    level=logging.INFO,
    format="%(asctime)s %(levelname)s [%(name)s] %(message)s",
)
logger = logging.getLogger(__name__)

STATIC_DIR = Path(__file__).resolve().parent / "static"


@asynccontextmanager
async def lifespan(_app: FastAPI) -> AsyncGenerator[None, None]:
    settings = get_settings()
    logger.info("Starting Krikbuzz Live (env=%s, groq=%s, sarvam=%s)", settings.environment, settings.has_groq, settings.has_sarvam)
    await db.connect()
    await seed_initial_data()
    await ws_hub.start_redis_if_configured()
    await simulator.start_demo_if_enabled()
    try:
        yield
    finally:
        await simulator.stop_all()
        await ws_hub.stop_redis()
        await db.close()
        logger.info("Krikbuzz Live shutdown complete.")


app = FastAPI(
    title="Krikbuzz Live API",
    version="1.0.0",
    description="Real-time cricket match centre with WebSockets, predictions, AI commentary, grounded Q&A, and Sarvam multilingual voice.",
    lifespan=lifespan,
)

settings = get_settings()
app.add_middleware(
    CORSMiddleware,
    allow_origins=settings.cors_origin_list if settings.environment == "development" else ["*"],
    allow_credentials=True,
    allow_methods=["*"],
    allow_headers=["*"],
)


@app.get("/api/health")
async def health() -> dict[str, str]:
    return {"status": "ok"}


@app.get("/api/config")
async def public_config() -> dict[str, object]:
    cfg = get_settings()
    return {
        "demoMatchId": cfg.demo_match_id,
        "hasGroq": cfg.has_groq,
        "hasSarvam": cfg.has_sarvam,
        "activeClients": ws_hub.client_count(),
    }


app.include_router(auth.router)
app.include_router(matches.router)
app.include_router(predictions.router)
app.include_router(chat.router)
app.include_router(ask.router)
app.include_router(voice.router)
app.include_router(admin.router)


@app.websocket("/ws")
async def websocket_endpoint(
    websocket: WebSocket,
    matchId: str = Query(default="demo"),
    since: int = Query(default=0, ge=0),
) -> None:
    await websocket.accept()
    match_id = matchId.strip() or "demo"

    # Register in REPLAYING state so any live balls firing during DB query are buffered
    conn = ws_hub.register(websocket, match_id, since_seq=since)
    try:
        rows = await db.fetch(
            """
            SELECT * FROM balls
            WHERE match_id = $1 AND seq > $2
            ORDER BY seq ASC
            LIMIT 500
            """,
            match_id,
            since,
        )
        missed_balls = [serialize_ball(r) for r in rows]
        await ws_hub.flush_replay_and_go_live(conn, missed_balls)

        while True:
            raw = await websocket.receive_text()
            try:
                msg = json.loads(raw)
            except (ValueError, TypeError):
                continue
            msg_type = msg.get("type")
            if msg_type == "preferences":
                ws_hub.update_preferences(conn, lang=msg.get("lang"), voice=msg.get("voice"))
            elif msg_type == "ping":
                await websocket.send_text(json.dumps({"type": "pong"}))
            elif msg_type == "reaction":
                emoji = str(msg.get("emoji") or "")
                if emoji in ALLOWED_REACTIONS:
                    allowed, _ = reaction_rate_limiter.check(f"react:{id(conn)}")
                    if allowed:
                        await ws_hub.broadcast_event(
                            match_id,
                            {"type": "reaction", "matchId": match_id, "emoji": emoji},
                        )
    except WebSocketDisconnect:
        pass
    except Exception as exc:
        logger.debug("WS connection closed for match '%s': %s", match_id, exc)
    finally:
        ws_hub.unregister(conn)


# Single-origin static hosting for compiled Next.js export (`output: 'export'`)
if STATIC_DIR.exists():
    next_assets = STATIC_DIR / "_next"
    if next_assets.exists():
        app.mount("/_next", StaticFiles(directory=str(next_assets)), name="next-assets")

    @app.get("/{full_path:path}")
    async def serve_spa(full_path: str):
        if full_path.startswith("api/") or full_path == "ws":
            raise HTTPException(status_code=404, detail="Not found")

        candidate = (STATIC_DIR / full_path).resolve()
        try:
            candidate.relative_to(STATIC_DIR.resolve())
        except ValueError:
            raise HTTPException(status_code=403, detail="Forbidden")

        if full_path and candidate.is_file():
            return FileResponse(candidate)

        nested_index = STATIC_DIR / full_path / "index.html"
        if full_path and nested_index.is_file():
            return FileResponse(nested_index)

        html_candidate = STATIC_DIR / f"{full_path}.html"
        if full_path and html_candidate.is_file():
            return FileResponse(html_candidate)

        index_file = STATIC_DIR / "index.html"
        if index_file.is_file():
            return FileResponse(index_file)

        return JSONResponse({"status": "ok", "message": "API running. Frontend static build not found."})
else:
    @app.get("/")
    async def root_status() -> dict[str, str]:
        return {
            "status": "ok",
            "service": "Krikbuzz Live API",
            "docs": "/docs",
        }
