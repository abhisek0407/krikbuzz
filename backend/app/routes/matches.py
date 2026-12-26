import json
from typing import Any

from fastapi import APIRouter, HTTPException, Query, status

from app.config import SUPPORTED_LANGUAGES
from app.cricket import build_match_facts, serialize_ball
from app.db import db
from app.simulator import simulator
from app.ws_hub import ws_hub

router = APIRouter(prefix="/api/matches", tags=["matches"])


@router.get("")
async def list_matches() -> dict[str, Any]:
    rows = await db.fetch(
        """
        SELECT id, title, team_a, team_b, overs_limit, status, current_round, last_seq, is_simulating, created_at
        FROM matches
        ORDER BY CASE WHEN id = 'demo' THEN 0 ELSE 1 END, created_at ASC
        """
    )
    matches = []
    for r in rows:
        round_no = int(r["current_round"])
        latest_ball = await db.fetchrow(
            """
            SELECT * FROM balls
            WHERE match_id = $1 AND round_number = $2
            ORDER BY seq DESC LIMIT 1
            """,
            r["id"],
            round_no,
        )
        sb = serialize_ball(latest_ball) if latest_ball else None
        matches.append(
            {
                "id": str(r["id"]),
                "title": str(r["title"]),
                "teamA": str(r["team_a"]),
                "teamB": str(r["team_b"]),
                "oversLimit": int(r["overs_limit"]),
                "status": str(r["status"]),
                "currentRound": round_no,
                "lastSeq": int(r["last_seq"]),
                "isSimulating": simulator.is_running(str(r["id"])) or bool(r["is_simulating"]),
                "activeViewers": ws_hub.client_count(str(r["id"])),
                "innings": sb["innings"] if sb else 1,
                "totalRuns": sb["totalRuns"] if sb else 0,
                "totalWickets": sb["totalWickets"] if sb else 0,
                "overs": sb["overs"] if sb else "0.0",
                "runRate": sb["runRate"] if sb else 0.0,
            }
        )
    return {"matches": matches}


@router.get("/{match_id}")
async def get_match_detail(match_id: str) -> dict[str, Any]:
    match_row = await db.fetchrow("SELECT * FROM matches WHERE id = $1", match_id)
    if not match_row:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail=f"Match '{match_id}' not found.")

    round_no = int(match_row["current_round"])
    ball_rows = await db.fetch(
        "SELECT * FROM balls WHERE match_id = $1 AND round_number = $2 ORDER BY seq ASC",
        match_id,
        round_no,
    )
    facts = build_match_facts(dict(match_row), [dict(r) for r in ball_rows])

    summary_rows = await db.fetch(
        """
        SELECT innings, summary, highlights, created_at
        FROM innings_summaries
        WHERE match_id = $1 AND round_number = $2
        ORDER BY innings ASC
        """,
        match_id,
        round_no,
    )
    summaries = []
    for sr in summary_rows:
        hl = sr["highlights"]
        if isinstance(hl, str):
            hl = json.loads(hl)
        summaries.append(
            {
                "innings": int(sr["innings"]),
                "summary": str(sr["summary"]),
                "highlights": hl if isinstance(hl, list) else [],
            }
        )

    return {
        "match": {
            "id": str(match_row["id"]),
            "title": str(match_row["title"]),
            "teamA": str(match_row["team_a"]),
            "teamB": str(match_row["team_b"]),
            "oversLimit": int(match_row["overs_limit"]),
            "status": str(match_row["status"]),
            "currentRound": round_no,
            "lastSeq": int(match_row["last_seq"]),
            "isSimulating": simulator.is_running(match_id) or bool(match_row["is_simulating"]),
            "activeViewers": ws_hub.client_count(match_id),
        },
        "scoreboard": facts,
        "inningsSummaries": summaries,
        "languages": [
            {"code": code, "label": cfg["label"], "native": cfg["native"]}
            for code, cfg in SUPPORTED_LANGUAGES.items()
        ],
    }


@router.get("/{match_id}/balls")
async def get_match_balls(
    match_id: str,
    since: int = Query(0, ge=0, description="Return all balls strictly after this sequence number"),
    limit: int = Query(500, ge=1, le=2000),
) -> dict[str, Any]:
    exists = await db.fetchval("SELECT 1 FROM matches WHERE id = $1", match_id)
    if not exists:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail=f"Match '{match_id}' not found.")

    if since == 0:
        rows = await db.fetch(
            """
            SELECT * FROM (
                SELECT * FROM balls
                WHERE match_id = $1
                ORDER BY seq DESC
                LIMIT $2
            ) recent
            ORDER BY seq ASC
            """,
            match_id,
            limit,
        )
    else:
        rows = await db.fetch(
            """
            SELECT * FROM balls
            WHERE match_id = $1 AND seq > $2
            ORDER BY seq ASC
            LIMIT $3
            """,
            match_id,
            since,
            limit,
        )
    balls = [serialize_ball(r) for r in rows]
    return {"balls": balls}


@router.get("/{match_id}/summary")
async def get_match_summaries(match_id: str) -> dict[str, Any]:
    match_row = await db.fetchrow("SELECT current_round FROM matches WHERE id = $1", match_id)
    if not match_row:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail=f"Match '{match_id}' not found.")
    rows = await db.fetch(
        """
        SELECT innings, summary, highlights
        FROM innings_summaries
        WHERE match_id = $1 AND round_number = $2
        ORDER BY innings ASC
        """,
        match_id,
        int(match_row["current_round"]),
    )
    summaries = []
    for sr in rows:
        hl = sr["highlights"]
        if isinstance(hl, str):
            hl = json.loads(hl)
        summaries.append({"innings": int(sr["innings"]), "summary": str(sr["summary"]), "highlights": hl})
    return {"summaries": summaries}
