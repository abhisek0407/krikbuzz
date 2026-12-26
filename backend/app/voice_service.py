import base64
import logging
import re
import uuid
from collections import OrderedDict
from typing import Any

import httpx

from app.config import SUPPORTED_LANGUAGES, get_settings

logger = logging.getLogger(__name__)


def _extract_digits(text: str) -> list[str]:
    return sorted(re.findall(r"\d+", text))


def digits_preserved(source_en: str, translated: str) -> bool:
    """Verify translated commentary/answer kept every numeric token intact."""
    src = _extract_digits(source_en)
    if not src:
        return True
    dst = _extract_digits(translated)
    return src == dst


class AudioLRUCache:
    """Bounded in-memory LRU cache so 1,000 fans share 1 Sarvam TTS call per (match, seq, lang)."""

    def __init__(self, max_items: int = 150) -> None:
        self.max_items = max_items
        self._store: OrderedDict[str, tuple[bytes, str]] = OrderedDict()

    def get(self, key: str) -> tuple[bytes, str] | None:
        item = self._store.get(key)
        if item is None:
            return None
        self._store.move_to_end(key)
        return item

    def put(self, key: str, data: bytes, media_type: str = "audio/wav") -> None:
        if key in self._store:
            self._store.move_to_end(key)
        self._store[key] = (data, media_type)
        while len(self._store) > self.max_items:
            self._store.popitem(last=False)

    def __len__(self) -> int:
        return len(self._store)


class VoiceService:
    def __init__(self) -> None:
        settings = get_settings()
        self.ball_audio_cache = AudioLRUCache(max_items=settings.audio_cache_max_items)
        self.ask_audio_cache = AudioLRUCache(max_items=60)

    def _headers(self, json_content: bool = True) -> dict[str, str]:
        settings = get_settings()
        headers = {"api-subscription-key": settings.sarvam_api_key.strip()}
        if json_content:
            headers["Content-Type"] = "application/json"
        return headers

    def get_ball_audio(self, match_id: str, seq: int, lang: str) -> tuple[bytes, str] | None:
        return self.ball_audio_cache.get(f"{match_id}:{seq}:{lang}")

    def get_ask_audio(self, clip_id: str) -> tuple[bytes, str] | None:
        return self.ask_audio_cache.get(clip_id)

    async def translate_text(self, text: str, target_lang: str, source_lang: str = "en") -> str:
        """Translate English cricket text to an Indian language with digit-preservation guard."""
        if not text or target_lang == source_lang or target_lang not in SUPPORTED_LANGUAGES:
            return text
        settings = get_settings()
        if not settings.has_sarvam:
            return text

        payload = {
            "input": text,
            "source_language_code": SUPPORTED_LANGUAGES[source_lang]["sarvam_code"],
            "target_language_code": SUPPORTED_LANGUAGES[target_lang]["sarvam_code"],
            "model": settings.sarvam_translate_model,
            "mode": "formal",
        }
        url = f"{settings.sarvam_base_url.rstrip('/')}/translate"
        try:
            async with httpx.AsyncClient(timeout=settings.sarvam_timeout_seconds) as client:
                resp = await client.post(url, headers=self._headers(), json=payload)
                resp.raise_for_status()
                translated = str(resp.json().get("translated_text") or "").strip()
                if not translated:
                    return text
                if not digits_preserved(text, translated):
                    logger.warning("Sarvam translation dropped/changed digits; falling back to English. src=%r dst=%r", text, translated)
                    return text
                return translated
        except Exception as exc:
            logger.warning("Sarvam translate failed (%s -> %s): %s", source_lang, target_lang, exc)
            return text

    async def _synthesize_tts_bytes(self, text: str, lang: str) -> bytes | None:
        settings = get_settings()
        if not settings.has_sarvam or not text.strip():
            return None
        lang_cfg = SUPPORTED_LANGUAGES.get(lang, SUPPORTED_LANGUAGES["en"])
        payload: dict[str, Any] = {
            "text": text[:500],
            "target_language_code": lang_cfg["sarvam_code"],
            "model": settings.sarvam_tts_model,
            "speaker": settings.sarvam_tts_speaker,
            "enable_preprocessing": True,
        }
        url = f"{settings.sarvam_base_url.rstrip('/')}/text-to-speech"
        try:
            async with httpx.AsyncClient(timeout=settings.sarvam_timeout_seconds) as client:
                resp = await client.post(url, headers=self._headers(), json=payload)
                resp.raise_for_status()
                audios = resp.json().get("audios") or []
                if not audios:
                    return None
                return base64.b64decode(audios[0])
        except Exception as exc:
            logger.warning("Sarvam TTS failed (lang=%s): %s", lang, exc)
            return None

    async def ensure_ball_tts(self, match_id: str, seq: int, lang: str, text: str) -> str | None:
        """Generate TTS ONCE per (match, seq, lang) and return the shared API audio URL."""
        cache_key = f"{match_id}:{seq}:{lang}"
        if self.ball_audio_cache.get(cache_key) is not None:
            return f"/api/audio/{match_id}/{seq}/{lang}"

        audio_bytes = await self._synthesize_tts_bytes(text, lang)
        if not audio_bytes:
            return None
        self.ball_audio_cache.put(cache_key, audio_bytes, "audio/wav")
        return f"/api/audio/{match_id}/{seq}/{lang}"

    async def synthesize_ask_tts(self, text: str, lang: str) -> str | None:
        audio_bytes = await self._synthesize_tts_bytes(text, lang)
        if not audio_bytes:
            return None
        clip_id = uuid.uuid4().hex
        self.ask_audio_cache.put(clip_id, audio_bytes, "audio/wav")
        return f"/api/audio/ask/{clip_id}"

    async def transcribe_audio(
        self,
        audio_bytes: bytes,
        filename: str = "recording.webm",
        content_type: str = "audio/webm",
        lang: str = "auto",
    ) -> dict[str, Any]:
        """Transcribe voice input via Sarvam Saaras STT (shared by Fan Chat & Ask the Match)."""
        settings = get_settings()
        if not settings.has_sarvam:
            return {
                "text": "",
                "lang": lang,
                "provider": "unavailable",
                "fallback": True,
                "detail": "SARVAM_API_KEY not configured; use browser SpeechRecognition fallback.",
            }

        language_code = "unknown"
        if lang in SUPPORTED_LANGUAGES:
            language_code = SUPPORTED_LANGUAGES[lang]["sarvam_code"]

        # Strip MIME parameters like ";codecs=opus" (Chrome MediaRecorder sends "audio/webm;codecs=opus",
        # which Sarvam STT rejects as 400 Invalid file type).
        base_mime = (content_type or "audio/webm").split(";", 1)[0].strip().lower()
        if base_mime in ("", "application/octet-stream", "video/webm", "audio/x-webm"):
            base_mime = "audio/webm"
        ext_map = {
            "audio/webm": "webm",
            "audio/ogg": "ogg",
            "audio/mp4": "mp4",
            "audio/mpeg": "mp3",
            "audio/wav": "wav",
            "audio/x-wav": "wav",
            "audio/flac": "flac",
        }
        ext = ext_map.get(base_mime, "webm")
        clean_filename = filename if (filename and "." in filename) else f"recording.{ext}"
        if "." in clean_filename and clean_filename.rsplit(".", 1)[-1].lower() not in ext_map.values():
            clean_filename = f"recording.{ext}"

        data = {
            "model": settings.sarvam_stt_model,
            "mode": "codemix",
            "language_code": language_code,
        }
        files = {
            "file": (clean_filename, audio_bytes, base_mime),
        }
        url = f"{settings.sarvam_base_url.rstrip('/')}/speech-to-text"
        try:
            async with httpx.AsyncClient(timeout=settings.sarvam_timeout_seconds) as client:
                resp = await client.post(url, headers=self._headers(json_content=False), data=data, files=files)
                if resp.status_code >= 400:
                    logger.warning("Sarvam STT %s: %s (mime=%s)", resp.status_code, resp.text[:300], base_mime)
                resp.raise_for_status()
                body = resp.json()
                transcript = str(body.get("transcript") or "").strip()
                detected = str(body.get("language_code") or language_code)
                return {
                    "text": transcript,
                    "lang": detected,
                    "provider": "sarvam",
                    "fallback": False,
                }
        except Exception as exc:
            logger.warning("Sarvam STT failed: %s", exc)
            return {
                "text": "",
                "lang": lang,
                "provider": "error",
                "fallback": True,
                "detail": "Sarvam STT request failed; use browser SpeechRecognition fallback.",
            }


voice_service = VoiceService()
