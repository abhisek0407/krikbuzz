from functools import lru_cache
from pydantic_settings import BaseSettings, SettingsConfigDict


SUPPORTED_LANGUAGES: dict[str, dict[str, str]] = {
    "en": {"label": "English", "native": "English", "sarvam_code": "en-IN", "browser_lang": "en-IN"},
    "hi": {"label": "Hindi", "native": "हिन्दी", "sarvam_code": "hi-IN", "browser_lang": "hi-IN"},
    "ta": {"label": "Tamil", "native": "தமிழ்", "sarvam_code": "ta-IN", "browser_lang": "ta-IN"},
    "te": {"label": "Telugu", "native": "తెలుగు", "sarvam_code": "te-IN", "browser_lang": "te-IN"},
}


class Settings(BaseSettings):
    model_config = SettingsConfigDict(
        env_file=(".env", "../.env"),
        env_file_encoding="utf-8",
        extra="ignore",
    )

    port: int = 8000
    environment: str = "development"
    database_url: str = "postgresql://krikbuzz:krikbuzz@localhost:5432/krikbuzz"

    jwt_secret: str = "dev-only-secret-change-in-production-32chars"
    jwt_algorithm: str = "HS256"
    jwt_expire_hours: int = 72

    admin_email: str = "admin@krikbuzz.live"
    admin_password: str = "ChangeMeAdmin123!"
    admin_name: str = "Match Admin"

    demo_match_id: str = "demo"
    demo_interval_seconds: float = 3.0
    demo_overs_limit: int = 6
    enable_demo_simulator: bool = True

    groq_api_key: str = ""
    groq_base_url: str = "https://api.groq.com/openai/v1"
    groq_fast_model: str = "qwen/qwen3.8-27b"
    groq_smart_model: str = "qwen/qwen3.8-27b"
    groq_timeout_seconds: float = 8.0

    sarvam_api_key: str = ""
    sarvam_base_url: str = "https://api.sarvam.ai"
    sarvam_translate_model: str = "sarvam-translate:v1"
    sarvam_tts_model: str = "bulbul:v3"
    sarvam_tts_speaker: str = "shubh"
    sarvam_stt_model: str = "saaras:v4"
    sarvam_timeout_seconds: float = 10.0

    audio_cache_max_items: int = 150
    chat_rate_limit_max: int = 5
    chat_rate_limit_window_seconds: int = 10
    ask_rate_limit_max: int = 15
    ask_rate_limit_window_seconds: int = 60

    cors_origins: str = "http://localhost:3000,http://127.0.0.1:3000"
    redis_url: str = ""

    @property
    def cors_origin_list(self) -> list[str]:
        return [o.strip() for o in self.cors_origins.split(",") if o.strip()]

    @property
    def has_groq(self) -> bool:
        return bool(self.groq_api_key.strip())

    @property
    def has_sarvam(self) -> bool:
        return bool(self.sarvam_api_key.strip())


@lru_cache
def get_settings() -> Settings:
    return Settings()
