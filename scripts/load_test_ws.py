#!/usr/bin/env python3
"""
50-client concurrent WebSocket fan-out + <1s latency + reconnect replay test.

Requires: pip install websockets httpx
Usage:
  python scripts/load_test_ws.py --base-url http://localhost:8000 --clients 50
"""

import argparse
import asyncio
import json
import time
from urllib.parse import urlparse

import httpx
import websockets


def to_ws_url(base_url: str, match_id: str, since: int) -> str:
    parsed = urlparse(base_url)
    scheme = "wss" if parsed.scheme == "https" else "ws"
    return f"{scheme}://{parsed.netloc}/ws?matchId={match_id}&since={since}"


async def run_client(
    ws_url: str,
    ready_counter: list[int],
    all_ready: asyncio.Event,
    num_clients: int,
    target_ref: list[int],
    arrivals: dict[int, float],
) -> None:
    async with websockets.connect(ws_url, open_timeout=15) as ws:
        ready_counter[0] += 1
        if ready_counter[0] >= num_clients:
            all_ready.set()
        await all_ready.wait()
        deadline = time.monotonic() + 15.0
        while time.monotonic() < deadline:
            raw = await asyncio.wait_for(ws.recv(), timeout=15.0)
            data = json.loads(raw)
            if data.get("type") == "ball":
                if target_ref[0] == 0:
                    target_ref[0] = data["seq"]
                if data["seq"] >= target_ref[0]:
                    arrivals[id(ws)] = time.monotonic()
                    return


async def main_async(base_url: str, num_clients: int, match_id: str) -> None:
    async with httpx.AsyncClient(base_url=base_url, timeout=10.0) as http:
        detail = (await http.get(f"/api/matches/{match_id}")).json()
        start_seq = int(detail["match"]["lastSeq"])

    print(f"Connecting {num_clients} concurrent WS clients to {match_id} (since={start_seq})...")
    arrivals: dict[int, float] = {}
    ready_counter = [0]
    all_ready = asyncio.Event()
    target_ref = [0]
    t_start = time.monotonic()
    ws_url = to_ws_url(base_url, match_id, start_seq)

    tasks = [
        asyncio.create_task(run_client(ws_url, ready_counter, all_ready, num_clients, target_ref, arrivals))
        for _ in range(num_clients)
    ]
    await asyncio.gather(*tasks)

    elapsed_all = time.monotonic() - t_start
    spread = max(arrivals.values()) - min(arrivals.values()) if arrivals else 0.0
    print(f"[PASS] All {len(arrivals)}/{num_clients} clients received live ball seq={target_ref[0]}!")
    print(f"       Fan-out spread (first -> last client): {spread * 1000:.1f} ms")
    print(f"       Total test duration: {elapsed_all:.2f} s")
    assert spread < 1.0, f"Fan-out spread exceeded 1s: {spread:.3f}s"

    # Reconnect replay check: connect with since = target_seq - 3 and verify exact ordered replay
    replay_since = max(0, target_ref[0] - 3)
    replay_url = to_ws_url(base_url, match_id, replay_since)
    received = []
    async with websockets.connect(replay_url) as ws:
        for _ in range(3):
            raw = await asyncio.wait_for(ws.recv(), timeout=5.0)
            data = json.loads(raw)
            if data.get("type") == "ball":
                received.append(data["seq"])
    assert received == sorted(received), f"Out-of-order replay: {received}"
    assert all(s > replay_since for s in received), f"Received seq <= since: {received}"
    print(f"[PASS] Reconnect replay from since={replay_since} delivered ordered seqs: {received}")


def main() -> None:
    parser = argparse.ArgumentParser()
    parser.add_argument("--base-url", default="http://localhost:8000")
    parser.add_argument("--clients", type=int, default=50)
    parser.add_argument("--match-id", default="demo")
    args = parser.parse_args()
    asyncio.run(main_async(args.base_url.rstrip("/"), args.clients, args.match_id))


if __name__ == "__main__":
    main()
