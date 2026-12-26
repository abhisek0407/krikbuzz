from typing import Any, Literal

from fastapi import APIRouter, Body, Depends, HTTPException, status
from pydantic import BaseModel, Field

from app.auth import require_admin
from app.db import db
from app.simulator import simulator

router = APIRouter(prefix="/api/matches", tags=["admin"])


class SimulateRequest(BaseModel):
    action: Literal["start", "stop", "step"] = "step"
    count: int = Field(default=1, ge=1, le=20)
    interval: float = Field(default=3.0, ge=0.5, le=15.0)


@router.post("/{match_id}/simulate")
async def simulate_match(
    match_id: str,
    body: SimulateRequest | None = Body(default=None),
    admin: dict[str, Any] = Depends(require_admin),
) -> dict[str, Any]:
    exists = await db.fetchval("SELECT 1 FROM matches WHERE id = $1", match_id)
    if not exists:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail=f"Match '{match_id}' not found.")

    req = body or SimulateRequest()

    if req.action == "start":
        await simulator.start(match_id, interval=req.interval)
        return {
            "status": "started",
            "matchId": match_id,
            "isSimulating": True,
            "interval": req.interval,
            "by": admin["email"],
        }

    if req.action == "stop":
        await simulator.stop(match_id)
        return {
            "status": "stopped",
            "matchId": match_id,
            "isSimulating": False,
            "by": admin["email"],
        }

    # action == "step"
    balls = []
    for _ in range(req.count):
        ball = await simulator.generate_next_ball(match_id)
        balls.append(ball)
    return {
        "status": "stepped",
        "matchId": match_id,
        "count": len(balls),
        "lastSeq": balls[-1]["seq"] if balls else None,
        "balls": balls,
        "by": admin["email"],
    }
