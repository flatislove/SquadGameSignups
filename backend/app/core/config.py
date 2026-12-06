from __future__ import annotations

from functools import lru_cache
from urllib.parse import parse_qsl, urlencode, urlsplit, urlunsplit
from zoneinfo import ZoneInfo, ZoneInfoNotFoundError

from pydantic import Field, field_validator
from pydantic_settings import BaseSettings, SettingsConfigDict


class Settings(BaseSettings):
    model_config = SettingsConfigDict(
        env_file=".env",
        env_file_encoding="utf-8",
        extra="ignore",
        case_sensitive=True,
        populate_by_name=True,
    )

    database_url: str = Field(..., alias="DATABASE_URL")
    session_secret: str = Field(..., alias="SESSION_SECRET")
    telegram_webhook_secret: str = Field(..., alias="TELEGRAM_WEBHOOK_SECRET")
    bot_token: str = Field(..., alias="BOT_TOKEN")
    bot_username: str = Field(..., alias="BOT_USERNAME")

    ocr_space_api_key: str = Field(default="", alias="OCR_SPACE_API_KEY")
    webapp_url: str = Field(
        default="https://flatislove.github.io/SquadGameSignups/",
        alias="WEBAPP_URL",
    )
    allowed_origins: str = Field(
        default="https://flatislove.github.io",
        alias="ALLOWED_ORIGINS",
    )

    timezone: str = Field(default="Asia/Almaty", alias="TIMEZONE")
    receipt_timezone: str = Field(default="Asia/Almaty", alias="RECEIPT_TIMEZONE")

    db_pool_size: int = Field(default=5, alias="DB_POOL_SIZE")
    db_max_overflow: int = Field(default=5, alias="DB_MAX_OVERFLOW")
    db_pool_timeout: int = Field(default=30, alias="DB_POOL_TIMEOUT")
    db_pool_recycle: int = Field(default=1800, alias="DB_POOL_RECYCLE")

    @field_validator("database_url")
    @classmethod
    def validate_and_normalize_database_url(cls, value: str) -> str:
        raw = value.strip().strip('"').strip("'")
        if not raw:
            raise ValueError("DATABASE_URL must not be empty")

        if raw.startswith("postgres://"):
            raw = "postgresql+asyncpg://" + raw[len("postgres://") :]
        elif raw.startswith("postgresql://"):
            raw = "postgresql+asyncpg://" + raw[len("postgresql://") :]
        elif not raw.startswith("postgresql+asyncpg://"):
            raise ValueError("DATABASE_URL must use postgresql://, postgres://, or postgresql+asyncpg://")

        parts = urlsplit(raw)
        filtered_query = [
            (k, v)
            for k, v in parse_qsl(parts.query, keep_blank_values=True)
            if k.lower() not in {"pgbouncer", "statement_cache_size", "prepared_statement_cache_size"}
        ]
        clean_query = urlencode(filtered_query)
        return urlunsplit((parts.scheme, parts.netloc, parts.path, clean_query, parts.fragment))

    @field_validator("session_secret", "telegram_webhook_secret", "bot_token", "bot_username")
    @classmethod
    def validate_non_empty(cls, value: str) -> str:
        cleaned = value.strip()
        if not cleaned:
            raise ValueError("Required secret or bot setting must not be empty")
        return cleaned

    @field_validator("timezone", "receipt_timezone")
    @classmethod
    def validate_iana_timezone(cls, value: str) -> str:
        cleaned = value.strip()
        try:
            ZoneInfo(cleaned)
        except ZoneInfoNotFoundError as exc:
            raise ValueError(f"Invalid IANA timezone: {cleaned}") from exc
        return cleaned

    @property
    def cors_origins(self) -> list[str]:
        origins = [item.strip().rstrip("/") for item in self.allowed_origins.split(",") if item.strip()]
        return origins or ["https://flatislove.github.io"]

    @property
    def app_zone(self) -> ZoneInfo:
        return ZoneInfo(self.timezone)

    @property
    def receipt_zone(self) -> ZoneInfo:
        return ZoneInfo(self.receipt_timezone)


@lru_cache(maxsize=1)
def get_settings() -> Settings:
    return Settings()


settings = get_settings()