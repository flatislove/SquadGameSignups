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
    SERVER_HOST: str = "0.0.0.0"
    SERVER_PORT: int = 10000

    model_config = SettingsConfigDict(env_file=".env", extra="ignore")

    @property
    def superuser_ids(self) -> list[int]:
        return [
            int(uid.strip())
            for uid in self.SUPERUSER_TELEGRAM_IDS.split(",")
            if uid.strip().isdigit()
        ]

    @property
    def cors_origins_list(self) -> list[str]:
        origins = [
            origin.strip()
            for origin in self.ALLOWED_ORIGINS.split(",")
            if origin.strip()
        ]
        if self.WEBAPP_BASE_URL and self.WEBAPP_BASE_URL.strip() not in origins:
            origins.append(self.WEBAPP_BASE_URL.strip())
        return origins

    @property
    def webapp_url(self) -> str:
        return self.WEBAPP_BASE_URL.rstrip("/")

    @property
    def effective_receipt_timezone(self) -> str:
        return self.RECEIPT_TIMEZONE.strip() or self.TIMEZONE


settings = Settings()