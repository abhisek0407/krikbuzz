#!/usr/bin/env python3
"""
Automated Contract Verification Suite for Krikbuzz Live.
Tests every endpoint listed in the Round 2 specification against a running URL.

Usage:
  python scripts/contract_test.py --base-url http://localhost:8000 --admin-email admin@krikbuzz.live --admin-password ChangeMeAdmin123!
"""

import argparse
import sys
import time
import httpx


def fail(msg: str) -> None:
    print(f"[FAIL] {msg}")
    sys.exit(1)


def ok(msg: str) -> None:
    print(f"[PASS] {msg}")


def main() -> None:
    parser = argparse.ArgumentParser()
    parser.add_argument("--base-url", default="http://localhost:8000")
    parser.add_argument("--admin-email", default="admin@krikbuzz.live")
    parser.add_argument("--admin-password", default="ChangeMeAdmin123!")
    args = parser.parse_args()

    base = args.base_url.rstrip("/")
    client = httpx.Client(base_url=base, timeout=15.0)

    # 1. Health
    r = client.get("/api/health")
    assert r.status_code == 200 and r.json().get("status") == "ok", r.text
    ok("GET /api/health -> { status: 'ok' }")

    # 2. Signup fan
    email = f"contract-{int(time.time())}@test.local"
    r = client.post("/api/auth/signup", json={"email": email, "password": "Password123!", "name": "Contract Fan", "role": "admin"})
    assert r.status_code == 201, r.text
    body = r.json()
    assert body["user"]["role"] == "fan", "Public signup MUST enforce fan role!"
    fan_token = body["token"]
    fan_headers = {"Authorization": f"Bearer {fan_token}"}
    ok("POST /api/auth/signup -> 201 (server enforces role='fan')")

    # 3. Login fan
    r = client.post("/api/auth/login", json={"email": email, "password": "Password123!"})
    assert r.status_code == 200 and r.json().get("token"), r.text
    ok("POST /api/auth/login -> 200 with Bearer token")

    # 4. Matches includes 'demo'
    r = client.get("/api/matches")
    assert r.status_code == 200, r.text
    match_ids = [m["id"] for m in r.json().get("matches", [])]
    assert "demo" in match_ids, f"'demo' missing from matches: {match_ids}"
    ok("GET /api/matches contains 'demo'")

    # 5. Balls replay query
    r = client.get("/api/matches/demo/balls?since=0")
    assert r.status_code == 200, r.text
    balls = r.json().get("balls", [])
    seqs = [b["seq"] for b in balls]
    assert seqs == sorted(seqs), "Balls must be ordered strictly ASC by seq"
    ok(f"GET /api/matches/demo/balls?since=0 returned {len(balls)} ordered balls")

    # 6. Admin enforcement on /simulate
    r = client.post("/api/matches/demo/simulate")
    assert r.status_code == 401, f"Expected 401 unauth, got {r.status_code}"
    r = client.post("/api/matches/demo/simulate", headers=fan_headers)
    assert r.status_code == 403, f"Expected 403 for fan, got {r.status_code}"
    ok("POST /api/matches/demo/simulate rejects unauth (401) and fan (403)")

    r = client.post("/api/auth/login", json={"email": args.admin_email, "password": args.admin_password})
    if r.status_code == 200:
        admin_headers = {"Authorization": f"Bearer {r.json()['token']}"}
        r = client.post("/api/matches/demo/simulate", headers=admin_headers, json={"action": "step", "count": 1})
        assert r.status_code == 200, r.text
        ok("POST /api/matches/demo/simulate allowed for admin (200)")
    else:
        print(f"[SKIP] Admin login failed ({r.status_code}) — pass --admin-email / --admin-password to test admin simulate")

    # 7. Predictions + duplicate check
    detail = client.get("/api/matches/demo").json()["scoreboard"]
    inn = detail["currentInnings"]
    next_over = detail["nextOpenOver"]
    if next_over <= detail["oversLimit"]:
        r = client.post("/api/matches/demo/predictions", headers=fan_headers, json={"innings": inn, "over": next_over, "bucket": "6-10"})
        assert r.status_code in (201, 409), r.text
        if r.status_code == 201:
            r2 = client.post("/api/matches/demo/predictions", headers=fan_headers, json={"innings": inn, "over": next_over, "bucket": "0-5"})
            assert r2.status_code == 409, f"Expected 409 duplicate prediction, got {r2.status_code}"
            ok("POST /api/matches/demo/predictions -> 201 then 409 on duplicate")
    else:
        ok("Predictions skipped (final over of round)")

    # 8. Leaderboard
    r = client.get("/api/matches/demo/leaderboard")
    assert r.status_code == 200 and isinstance(r.json().get("leaderboard"), list), r.text
    ok("GET /api/matches/demo/leaderboard -> 200")

    # 9. Chat moderation (422) & rate limit (429)
    r = client.post("/api/matches/demo/chat", headers=fan_headers, json={"text": "You are an idiot moron"})
    assert r.status_code == 422, f"Expected 422 moderation block, got {r.status_code}: {r.text}"
    ok("POST /api/matches/demo/chat blocks abuse -> 422")

    statuses = []
    for i in range(6):
        r = client.post("/api/matches/demo/chat", headers=fan_headers, json={"text": f"Great shot #{i}!"})
        statuses.append(r.status_code)
    assert 429 in statuses, f"Expected 429 rate limit within 6 rapid messages, got {statuses}"
    ok(f"POST /api/matches/demo/chat enforces 5/10s rate limit -> {statuses}")

    # 10. Grounded Ask the match
    r = client.post("/api/matches/demo/ask", json={"question": "Who is the top scorer?"})
    assert r.status_code == 200 and r.json().get("answer"), r.text
    ok(f"POST /api/matches/demo/ask -> {r.json()['answer'][:80]}...")

    print("\nALL CONTRACT CHECKS PASSED!")


if __name__ == "__main__":
    main()
