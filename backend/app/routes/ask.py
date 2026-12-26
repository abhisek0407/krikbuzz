from typing import Any

from fastapi import APIRouter, Depends, HTTPException, Request, status
from pydantic import BaseModel, Field

from app.ai_service import ai_service
from app.auth import get_client_ip, get_optional_user
from app.config import SUPPORTED_LANGUAGES, get_settings
from app.cricket import build_match_facts
from app.db import db
from app.rate_limit import SlidingWindowRateLimiter
from app.voice_service import voice_service

router = APIRouter(prefix="/api/matches", tags=["ask"])

_settings = get_settings()
ask_rate_limiter = SlidingWindowRateLimiter(
    max_requests=_settings.ask_rate_limit_max,
    window_seconds=_settings.ask_rate_limit_window_seconds,
)


class AskRequest(BaseModel):
    question: str = Field(..., min_length=2, max_length=300)
    lang: str = Field(default="en", max_length=10)
    voice: bool = Field(default=False)


@router.post("/{match_id}/ask")
async def ask_the_match(
    match_id: str,
    body: AskRequest,
    request: Request,
    user: dict[str, Any] | None = Depends(get_optional_user),
) -> dict[str, Any]:
    question = body.question.strip()
    if len(question) < 2:
        raise HTTPException(status_code=status.HTTP_400_BAD_REQUEST, detail="Please enter a question.")

    lang = body.lang.strip().lower() if body.lang else "en"
    if lang not in SUPPORTED_LANGUAGES:
        lang = "en"

    # Rate limit by user_id when authenticated, otherwise by client IP
    rl_key = f"ask:user:{user['id']}" if user else f"ask:ip:{get_client_ip(request)}"
    allowed, retry_after = ask_rate_limiter.check(rl_key)
    if not allowed:
        raise HTTPException(
            status_code=status.HTTP_429_TOO_MANY_REQUESTS,
            detail=f"Too many questions. Please retry in {retry_after}s.",
            headers={"Retry-After": str(retry_after)},
        )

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

    # Grounded English answer from deterministic SQL facts + Groq temp=0 + numeric guardrail
    result = await ai_service.answer_match_question(question, facts)
    answer_text = result["answer"]
    effective_lang = "en"

    # Optional Sarvam translation with digit-preservation check
    if lang != "en":
        translated = await voice_service.translate_text(answer_text, lang, source_lang="en")
        if translated != answer_text:
            answer_text = translated
            effective_lang = lang

    audio_url: str | None = None
    if body.voice:
        audio_url = await voice_service.synthesize_ask_tts(answer_text, effective_lang)

    return {
        "answer": answer_text,
        "englishAnswer": result["answer"],
        "grounded": result["grounded"],
        "refused": result["refused"],
        "lang": effective_lang,
        "provider": result["provider"],
        "audioUrl": audio_url,
    }
