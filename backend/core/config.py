import re

from pydantic import field_validator
from pydantic_settings import BaseSettings, SettingsConfigDict

_INT_RE = re.compile(r"^-?\d+$")


class Settings(BaseSettings):
    BOT_TOKEN: str
    BOT_USERNAME: str = "squad_game_signups_bot"
    SUPABASE_URL: str
    SUPABASE_SERVICE_KEY: str

    WEBAPP_BASE_URL: str = "https://volleyballrender.onrender.com"
    ALLOWED_ORIGINS: str = "http://localhost:3000,http://127.0.0.1:3000"
    TIMEZONE: str = "Asia/Almaty"
    RECEIPT_TIMEZONE: str = ""
    SUPERUSER_TELEGRAM_IDS: str = ""
    OCR_SPACE_API_KEY: str = ""
    SCOREBOARD_API_TOKEN: str = ""

    DEFAULT_PLAYER_LIMIT: int = 18
    MAX_STARTAPP_LEN: int = 480
    MAX_UPLOAD_MB: int = 10
    INIT_DATA_MAX_AGE_SECONDS: int = 86400
    ADMIN_CACHE_TTL_SECONDS: int = 120
    SCOREBOARD_POLL_INTERVAL_SECONDS: int = 2
    SERVER_HOST: str = "0.0.0.0"
    SERVER_PORT: int = 10000

    model_config = SettingsConfigDict(env_file=".env", extra="ignore")

    @field_validator(
        "DEFAULT_PLAYER_LIMIT",
        "MAX_STARTAPP_LEN",
        "MAX_UPLOAD_MB",
        "INIT_DATA_MAX_AGE_SECONDS",
        "ADMIN_CACHE_TTL_SECONDS",
        "SCOREBOARD_POLL_INTERVAL_SECONDS",
        "SERVER_PORT",
    )
    @classmethod
    def _ensure_positive_int(cls, value: int) -> int:
        if isinstance(value, bool):
            raise ValueError("Configuration value must be an integer, not boolean")
        int_val = int(value)
        if int_val <= 0:
            raise ValueError("Configuration value must be positive")
        return int_val

    @field_validator("BOT_TOKEN", "SUPABASE_URL", "SUPABASE_SERVICE_KEY")
    @classmethod
    def _ensure_non_empty_secret(cls, value: str) -> str:
        cleaned = str(value or "").strip()
        if not cleaned:
            raise ValueError("Required configuration value must not be empty")
        return cleaned

    @field_validator("WEBAPP_BASE_URL")
    @classmethod
    def _ensure_valid_webapp_url(cls, value: str) -> str:
        cleaned = str(value or "").strip().rstrip("/")
        if not cleaned or not re.match(r"^https?://", cleaned, flags=re.IGNORECASE):
            raise ValueError("WEBAPP_BASE_URL must start with http:// or https://")
        return cleaned

    @property
    def superuser_ids(self) -> list[int]:
        ids: list[int] = []
        seen: set[int] = set()
        for raw in self.SUPERUSER_TELEGRAM_IDS.split(","):
            token = raw.strip()
            if _INT_RE.match(token):
                uid = int(token)
                if uid not in seen:
                    seen.add(uid)
                    ids.append(uid)
        return ids

    @property
    def clean_bot_username(self) -> str:
        return self.BOT_USERNAME.strip().lstrip("@")

    @property
    def cors_origins_list(self) -> list[str]:
        origins: list[str] = []
        seen: set[str] = set()
        for raw in self.ALLOWED_ORIGINS.split(","):
            normalized = raw.strip().rstrip("/")
            if normalized and normalized not in seen:
                seen.add(normalized)
                origins.append(normalized)
        clean_webapp = self.webapp_url
        if clean_webapp and clean_webapp not in seen:
            origins.append(clean_webapp)
        return origins

    @property
    def webapp_url(self) -> str:
        return self.WEBAPP_BASE_URL.strip().rstrip("/")

    @property
    def effective_receipt_timezone(self) -> str:
        return self.RECEIPT_TIMEZONE.strip() or self.TIMEZONE


settings = Settings()