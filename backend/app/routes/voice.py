from typing import Any

from fastapi import APIRouter, Depends, File, Form, HTTPException, Query, Request, Response, UploadFile, status

from app.auth import get_client_ip, get_optional_user
from app.config import SUPPORTED_LANGUAGES
from app.db import db
from app.rate_limit import SlidingWindowRateLimiter
from app.voice_service import voice_service

router = APIRouter(tags=["voice"])

stt_rate_limiter = SlidingWindowRateLimiter(max_requests=20, window_seconds=60)


@router.get("/api/matches/{match_id}/commentary")
async def get_localized_commentary(
    match_id: str,
    seq: int = Query(..., ge=1),
    lang: str = Query("en"),
    voice: bool = Query(False),
) -> dict[str, Any]:
    lang = lang.strip().lower()
    if lang not in SUPPORTED_LANGUAGES:
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail=f"Unsupported language '{lang}'. Supported: {', '.join(SUPPORTED_LANGUAGES.keys())}.",
        )

    ball_row = await db.fetchrow(
        "SELECT commentary FROM balls WHERE match_id = $1 AND seq = $2",
        match_id,
        seq,
    )
    if not ball_row:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Ball not found.")

    en_text = str(ball_row["commentary"] or "")
    cached = await db.fetchrow(
        "SELECT text, has_audio FROM ball_commentary WHERE match_id = $1 AND seq = $2 AND lang = $3",
        match_id,
        seq,
        lang,
    )
    if cached:
        text = str(cached["text"])
    elif lang == "en":
        text = en_text
    else:
        text = await voice_service.translate_text(en_text, lang, source_lang="en")
        await db.execute(
            """
            INSERT INTO ball_commentary (match_id, seq, lang, text, has_audio)
            VALUES ($1, $2, $3, $4, false)
            ON CONFLICT (match_id, seq, lang) DO UPDATE SET text = EXCLUDED.text
            """,
            match_id,
            seq,
            lang,
            text,
        )

    audio_url: str | None = None
    if voice and text:
        audio_url = await voice_service.ensure_ball_tts(match_id, seq, lang, text)
        if audio_url:
            await db.execute(
                "UPDATE ball_commentary SET has_audio = true WHERE match_id = $1 AND seq = $2 AND lang = $3",
                match_id,
                seq,
                lang,
            )
    elif voice_service.get_ball_audio(match_id, seq, lang) is not None:
        audio_url = f"/api/audio/{match_id}/{seq}/{lang}"

    return {"matchId": match_id, "seq": seq, "lang": lang, "text": text, "audioUrl": audio_url}


@router.get("/api/audio/{match_id}/{seq}/{lang}")
async def get_ball_audio_clip(match_id: str, seq: int, lang: str) -> Response:
    cached = voice_service.get_ball_audio(match_id, seq, lang)
    if cached is None:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Audio clip not cached.")
    audio_bytes, media_type = cached
    return Response(
        content=audio_bytes,
        media_type=media_type,
        headers={"Cache-Control": "public, max-age=300"},
    )


@router.get("/api/audio/ask/{clip_id}")
async def get_ask_audio_clip(clip_id: str) -> Response:
    cached = voice_service.get_ask_audio(clip_id)
    if cached is None:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="Audio clip expired or not found.")
    audio_bytes, media_type = cached
    return Response(content=audio_bytes, media_type=media_type)


@router.post("/api/voice/transcribe")
async def transcribe_voice(
    request: Request,
    file: UploadFile = File(...),
    lang: str = Form("auto"),
    user: dict[str, Any] | None = Depends(get_optional_user),
) -> dict[str, Any]:
    rl_key = f"stt:user:{user['id']}" if user else f"stt:ip:{get_client_ip(request)}"
    allowed, retry_after = stt_rate_limiter.check(rl_key)
    if not allowed:
        raise HTTPException(
            status_code=status.HTTP_429_TOO_MANY_REQUESTS,
            detail=f"Voice transcription rate limit reached. Retry in {retry_after}s.",
            headers={"Retry-After": str(retry_after)},
        )

    audio_bytes = await file.read()
    if not audio_bytes:
        raise HTTPException(status_code=status.HTTP_400_BAD_REQUEST, detail="Empty audio recording.")
    if len(audio_bytes) > 5 * 1024 * 1024:
        raise HTTPException(status_code=status.HTTP_413_REQUEST_ENTITY_TOO_LARGE, detail="Audio file exceeds 5 MB limit.")

    result = await voice_service.transcribe_audio(
        audio_bytes=audio_bytes,
        filename=file.filename or "recording.webm",
        content_type=file.content_type or "audio/webm",
        lang=lang.strip().lower() if lang else "auto",
    )
    return result
