from typing import Any

import asyncpg
from fastapi import APIRouter, Depends, HTTPException, status
from pydantic import BaseModel, Field

from app.auth import require_auth
from app.cricket import PREDICTION_BUCKETS
from app.db import db

router = APIRouter(prefix="/api/matches", tags=["predictions"])


class PredictionRequest(BaseModel):
    innings: int = Field(..., ge=1, le=2)
    over: int = Field(..., ge=1, le=50)
    bucket: str


@router.post("/{match_id}/predictions", status_code=status.HTTP_201_CREATED)
async def create_prediction(
    match_id: str,
    body: PredictionRequest,
    user: dict[str, Any] = Depends(require_auth),
) -> dict[str, Any]:
    if body.bucket not in PREDICTION_BUCKETS:
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail=f"Invalid bucket '{body.bucket}'. Must be one of: {', '.join(PREDICTION_BUCKETS)}.",
        )

    match_row = await db.fetchrow("SELECT id, overs_limit, current_round FROM matches WHERE id = $1", match_id)
    if not match_row:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail=f"Match '{match_id}' not found.")

    overs_limit = int(match_row["overs_limit"])
    round_no = int(match_row["current_round"])
    if body.over > overs_limit:
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail=f"Over {body.over} exceeds this match's {overs_limit}-over limit.",
        )

    # Lock check: reject if this over (or any later innings/over in this round) has already started
    started = await db.fetchval(
        """
        SELECT 1 FROM balls
        WHERE match_id = $1 AND round_number = $2
          AND (
              (innings = $3 AND over_number >= $4)
              OR (innings > $3)
          )
        LIMIT 1
        """,
        match_id,
        round_no,
        body.innings,
        body.over,
    )
    if started:
        raise HTTPException(
            status_code=status.HTTP_409_CONFLICT,
            detail=f"Predictions are locked: innings {body.innings}, over {body.over} has already started.",
        )

    try:
        row = await db.fetchrow(
            """
            INSERT INTO predictions (match_id, round_number, user_id, innings, over_number, bucket, status)
            VALUES ($1, $2, $3::uuid, $4, $5, $6, 'pending')
            RETURNING id, match_id, round_number, user_id, innings, over_number, bucket, actual_runs, points_awarded, status, created_at
            """,
            match_id,
            round_no,
            user["id"],
            body.innings,
            body.over,
            body.bucket,
        )
    except asyncpg.UniqueViolationError as exc:
        raise HTTPException(
            status_code=status.HTTP_409_CONFLICT,
            detail=f"You already submitted a prediction for innings {body.innings}, over {body.over}.",
        ) from exc

    return {
        "prediction": {
            "id": int(row["id"]),
            "matchId": str(row["match_id"]),
            "roundNumber": int(row["round_number"]),
            "userId": str(row["user_id"]),
            "innings": int(row["innings"]),
            "over": int(row["over_number"]),
            "bucket": str(row["bucket"]),
            "actualRuns": row["actual_runs"],
            "pointsAwarded": row["points_awarded"],
            "status": str(row["status"]),
            "createdAt": row["created_at"].isoformat(),
        }
    }


@router.get("/{match_id}/predictions/me")
async def my_predictions(
    match_id: str,
    user: dict[str, Any] = Depends(require_auth),
) -> dict[str, Any]:
    match_row = await db.fetchrow("SELECT current_round FROM matches WHERE id = $1", match_id)
    if not match_row:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail=f"Match '{match_id}' not found.")
    rows = await db.fetch(
        """
        SELECT id, round_number, innings, over_number, bucket, actual_runs, points_awarded, status, created_at
        FROM predictions
        WHERE match_id = $1 AND round_number = $2 AND user_id = $3::uuid
        ORDER BY innings DESC, over_number DESC
        """,
        match_id,
        int(match_row["current_round"]),
        user["id"],
    )
    return {
        "predictions": [
            {
                "id": int(r["id"]),
                "roundNumber": int(r["round_number"]),
                "innings": int(r["innings"]),
                "over": int(r["over_number"]),
                "bucket": str(r["bucket"]),
                "actualRuns": r["actual_runs"],
                "pointsAwarded": r["points_awarded"],
                "status": str(r["status"]),
                "createdAt": r["created_at"].isoformat(),
            }
            for r in rows
        ]
    }


@router.get("/{match_id}/leaderboard")
async def get_leaderboard(match_id: str) -> dict[str, Any]:
    exists = await db.fetchval("SELECT 1 FROM matches WHERE id = $1", match_id)
    if not exists:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail=f"Match '{match_id}' not found.")

    rows = await db.fetch(
        """
        SELECT
            u.id AS user_id,
            u.name AS user_name,
            COALESCE(SUM(p.points_awarded), 0)::int AS points,
            COUNT(*) FILTER (WHERE p.status = 'scored')::int AS scored_count,
            COUNT(*) FILTER (WHERE p.points_awarded = 10)::int AS exact_hits,
            COUNT(*) FILTER (WHERE p.points_awarded = 3)::int AS adjacent_hits
        FROM predictions p
        JOIN users u ON u.id = p.user_id
        WHERE p.match_id = $1
        GROUP BY u.id, u.name
        ORDER BY points DESC, exact_hits DESC, adjacent_hits DESC, u.name ASC
        LIMIT 50
        """,
        match_id,
    )
    leaderboard = [
        {
            "rank": idx + 1,
            "userId": str(r["user_id"]),
            "name": str(r["user_name"]),
            "points": int(r["points"]),
            "predictions": int(r["scored_count"]),
            "exactHits": int(r["exact_hits"]),
            "adjacentHits": int(r["adjacent_hits"]),
        }
        for idx, r in enumerate(rows)
    ]
    return {"leaderboard": leaderboard}
