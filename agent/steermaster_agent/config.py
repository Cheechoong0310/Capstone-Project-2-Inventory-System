"""Settings read from the environment (agent/.env locally, service variables on Cloud Run)."""

import os
from dataclasses import dataclass


@dataclass(frozen=True)
class Settings:
    telegram_bot_token: str
    gemini_api_key: str
    gemini_model: str
    gemini_fallback_model: str
    supabase_url: str
    supabase_service_key: str
    mode: str
    webhook_url: str
    webhook_secret: str
    port: int


def load_settings() -> Settings:
    s = Settings(
        telegram_bot_token=os.environ.get("TELEGRAM_BOT_TOKEN", "").strip(),
        gemini_api_key=os.environ.get("GEMINI_API_KEY", "").strip(),
        gemini_model=os.environ.get("GEMINI_MODEL", "gemini-3.5-flash").strip(),
        gemini_fallback_model=os.environ.get("GEMINI_FALLBACK_MODEL", "gemini-3.5-flash-lite").strip(),
        supabase_url=os.environ.get("SUPABASE_URL", "").strip().rstrip("/"),
        supabase_service_key=os.environ.get("SUPABASE_SERVICE_ROLE_KEY", "").strip(),
        mode=os.environ.get("MODE", "polling").strip().lower(),
        webhook_url=os.environ.get("WEBHOOK_URL", "").strip().rstrip("/"),
        webhook_secret=os.environ.get("WEBHOOK_SECRET", "").strip(),
        port=int(os.environ.get("PORT", "8080")),
    )
    missing = [name for name, value in [
        ("TELEGRAM_BOT_TOKEN", s.telegram_bot_token),
        ("GEMINI_API_KEY", s.gemini_api_key),
        ("SUPABASE_URL", s.supabase_url),
        ("SUPABASE_SERVICE_ROLE_KEY", s.supabase_service_key),
    ] if not value]
    if s.mode == "webhook":
        missing += [name for name, value in [("WEBHOOK_URL", s.webhook_url), ("WEBHOOK_SECRET", s.webhook_secret)] if not value]
    if s.mode not in ("polling", "webhook"):
        raise SystemExit("MODE must be 'polling' or 'webhook'")
    if missing:
        raise SystemExit(f"Missing settings in agent/.env: {', '.join(missing)}")
    return s
