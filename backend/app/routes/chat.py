from typing import Any

from fastapi import APIRouter, Depends, HTTPException, Query, status
from pydantic import BaseModel, Field

from app.ai_service import ai_service
from app.auth import require_auth
from app.config import get_settings
from app.db import db
from app.rate_limit import SlidingWindowRateLimiter
from app.ws_hub import ws_hub

router = APIRouter(prefix="/api/matches", tags=["chat"])

_settings = get_settings()
chat_rate_limiter = SlidingWindowRateLimiter(
    max_requests=_settings.chat_rate_limit_max,
    window_seconds=_settings.chat_rate_limit_window_seconds,
)


class ChatRequest(BaseModel):
    text: str = Field(..., min_length=1, max_length=300)


@router.get("/{match_id}/chat")
async def get_chat_history(
    match_id: str,
    limit: int = Query(50, ge=1, le=200),
) -> dict[str, Any]:
    exists = await db.fetchval("SELECT 1 FROM matches WHERE id = $1", match_id)
    if not exists:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail=f"Match '{match_id}' not found.")

    rows = await db.fetch(
        """
        SELECT id, match_id, user_id, user_name, text, created_at
        FROM chat_messages
        WHERE match_id = $1
        ORDER BY created_at DESC, id DESC
        LIMIT $2
        """,
        match_id,
        limit,
    )
    messages = [
        {
            "type": "chat",
            "id": int(r["id"]),
            "matchId": str(r["match_id"]),
            "userId": str(r["user_id"]),
            "userName": str(r["user_name"]),
            "text": str(r["text"]),
            "createdAt": r["created_at"].isoformat(),
        }
        for r in reversed(rows)
    ]
    return {"messages": messages}


@router.post("/{match_id}/chat", status_code=status.HTTP_201_CREATED)
async def post_chat_message(
    match_id: str,
    body: ChatRequest,
    user: dict[str, Any] = Depends(require_auth),
) -> dict[str, Any]:
    text = body.text.strip()
    if not text:
        raise HTTPException(status_code=status.HTTP_400_BAD_REQUEST, detail="Message cannot be empty.")

    exists = await db.fetchval("SELECT 1 FROM matches WHERE id = $1", match_id)
    if not exists:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail=f"Match '{match_id}' not found.")

    # 1. Check sliding-window rate limit FIRST (5 messages / 10 seconds per fan -> HTTP 429)
    allowed_rate, retry_after = chat_rate_limiter.check(f"chat:{user['id']}")
    if not allowed_rate:
        raise HTTPException(
            status_code=status.HTTP_429_TOO_MANY_REQUESTS,
            detail=f"Rate limit exceeded ({_settings.chat_rate_limit_max} messages per {_settings.chat_rate_limit_window_seconds}s). Please wait {retry_after}s.",
            headers={"Retry-After": str(retry_after)},
        )

    # 2. Local blocklist + Groq AI moderation (-> HTTP 422 on abusive text)
    is_clean, reason = await ai_service.moderate_chat(text)
    if not is_clean:
        raise HTTPException(
            status_code=status.HTTP_422_UNPROCESSABLE_ENTITY,
            detail=reason or "Message blocked by AI moderation.",
        )

    # 3. Persist & broadcast in real time
    row = await db.fetchrow(
        """
        INSERT INTO chat_messages (match_id, user_id, user_name, text)
        VALUES ($1, $2::uuid, $3, $4)
        RETURNING id, match_id, user_id, user_name, text, created_at
        """,
        match_id,
        user["id"],
        user["name"],
        text,
    )
    msg_payload = {
        "type": "chat",
        "id": int(row["id"]),
        "matchId": str(row["match_id"]),
        "userId": str(row["user_id"]),
        "userName": str(row["user_name"]),
        "text": str(row["text"]),
        "createdAt": row["created_at"].isoformat(),
    }
    await ws_hub.broadcast_event(match_id, msg_payload)
    return {"message": msg_payload}
