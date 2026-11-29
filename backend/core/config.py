from pydantic import field_validator
from pydantic_settings import BaseSettings, SettingsConfigDict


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

    DEFAULT_PLAYER_LIMIT: int = 18
    MAX_STARTAPP_LEN: int = 480
    MAX_UPLOAD_MB: int = 10
    INIT_DATA_MAX_AGE_SECONDS: int = 86400
    ADMIN_CACHE_TTL_SECONDS: int = 120
    SERVER_HOST: str = "0.0.0.0"
    SERVER_PORT: int = 10000

    model_config = SettingsConfigDict(env_file=".env", extra="ignore")

    @field_validator(
        "DEFAULT_PLAYER_LIMIT",
        "MAX_STARTAPP_LEN",
        "MAX_UPLOAD_MB",
        "INIT_DATA_MAX_AGE_SECONDS",
        "ADMIN_CACHE_TTL_SECONDS",
        "SERVER_PORT",
    )
    @classmethod
    def _ensure_positive_int(cls, value: int) -> int:
        if int(value) <= 0:
            raise ValueError("Configuration value must be positive")
        return int(value)

    @property
    def superuser_ids(self) -> list[int]:
        return [
            int(uid.strip())
            for uid in self.SUPERUSER_TELEGRAM_IDS.split(",")
            if uid.strip().isdigit()
        ]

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