from __future__ import annotations

import os
from functools import lru_cache
from typing import Any
from urllib.parse import parse_qsl, urlencode, urlsplit, urlunsplit
from zoneinfo import ZoneInfo, ZoneInfoNotFoundError

from pydantic import AliasChoices, Field, field_validator, model_validator
from pydantic_settings import BaseSettings, SettingsConfigDict


def _clean_text(value: Any) -> str:
    if value is None:
        return ""
    return " ".join(str(value).strip().strip('"').strip("'").split())


def _normalize_url_no_trailing_slash(value: str) -> str:
    return value.strip().rstrip("/")


class Settings(BaseSettings):
    model_config = SettingsConfigDict(
        env_file=".env",
        env_file_encoding="utf-8",
        extra="ignore",
        case_sensitive=False,
        populate_by_name=True,
    )

    database_url: str = Field(..., alias="DATABASE_URL")
    session_secret: str = Field(..., alias="SESSION_SECRET")
    telegram_webhook_secret: str = Field(..., alias="TELEGRAM_WEBHOOK_SECRET")
    bot_token: str = Field(..., alias="BOT_TOKEN")
    bot_username: str = Field(..., alias="BOT_USERNAME")

    ocr_space_api_key: str = Field(default="", alias="OCR_SPACE_API_KEY")
    webapp_url: str = Field(default="", alias="WEBAPP_URL")
    allowed_origins: str = Field(default="", alias="ALLOWED_ORIGINS")

    scoreboard_api_base_url: str = Field(
        default="https://scoreboard-khn8.onrender.com",
        validation_alias=AliasChoices("SCOREBOARD_API_BASE_URL", "scoreboard_api_base_url"),
    )

    timezone: str = Field(default="Asia/Almaty", alias="TIMEZONE")
    receipt_timezone: str = Field(default="Asia/Almaty", alias="RECEIPT_TIMEZONE")

    db_pool_size: int = Field(default=5, ge=1, le=100, alias="DB_POOL_SIZE")
    db_max_overflow: int = Field(default=5, ge=0, le=100, alias="DB_MAX_OVERFLOW")
    db_pool_timeout: int = Field(default=30, ge=1, le=300, alias="DB_POOL_TIMEOUT")
    db_pool_recycle: int = Field(default=1800, ge=60, le=86400, alias="DB_POOL_RECYCLE")

    @model_validator(mode="before")
    @classmethod
    def populate_bot_username_from_env(cls, data: Any) -> Any:
        if not isinstance(data, dict):
            return data
        current = data.get("bot_username") or data.get("BOT_USERNAME")
        if not current:
            env_username = os.getenv("BOT_USERNAME") or os.getenv("bot_username")
            if env_username:
                updated = dict(data)
                updated["BOT_USERNAME"] = env_username
                return updated
        return data

    @field_validator("database_url")
    @classmethod
    def validate_and_normalize_database_url(cls, value: Any) -> str:
        raw = _clean_text(value)
        if not raw:
            raise ValueError("DATABASE_URL must not be empty")

        if raw.startswith("postgres://"):
            raw = "postgresql+asyncpg://" + raw[len("postgres://") :]
        elif raw.startswith("postgresql://"):
            raw = "postgresql+asyncpg://" + raw[len("postgresql://") :]
        elif not raw.startswith("postgresql+asyncpg://"):
            raise ValueError(
                "DATABASE_URL must use postgresql://, postgres://, or postgresql+asyncpg://"
            )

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
    def validate_non_empty(cls, value: Any) -> str:
        cleaned = _clean_text(value)
        if not cleaned:
            raise ValueError("Required secret or bot setting must not be empty")
        return cleaned

    @field_validator("bot_username")
    @classmethod
    def normalize_bot_username(cls, value: str) -> str:
        return value.lstrip("@").strip()

    @field_validator("webapp_url")
    @classmethod
    def normalize_webapp_url(cls, value: Any) -> str:
        cleaned = _clean_text(value)
        if not cleaned:
            return ""
        if not (cleaned.startswith("https://") or cleaned.startswith("http://")):
            raise ValueError("WEBAPP_URL must start with http:// or https://")
        return cleaned

    @field_validator("scoreboard_api_base_url", mode="before")
    @classmethod
    def normalize_scoreboard_api_base_url(cls, value: Any) -> str:
        cleaned = _normalize_url_no_trailing_slash(_clean_text(value))
        if not cleaned:
            return "https://scoreboard-khn8.onrender.com"
        if not (cleaned.startswith("https://") or cleaned.startswith("http://")):
            raise ValueError("SCOREBOARD_API_BASE_URL must start with http:// or https://")
        return cleaned

    @field_validator("timezone", "receipt_timezone")
    @classmethod
    def validate_iana_timezone(cls, value: Any) -> str:
        cleaned = _clean_text(value)
        try:
            ZoneInfo(cleaned)
        except ZoneInfoNotFoundError as exc:
            raise ValueError(f"Invalid IANA timezone: {cleaned}") from exc
        return cleaned

    @property
    def cors_origins(self) -> list[str]:
        seen: set[str] = set()
        origins: list[str] = []
        for item in self.allowed_origins.split(","):
            normalized = _normalize_url_no_trailing_slash(item)
            if normalized and normalized not in seen:
                seen.add(normalized)
                origins.append(normalized)
        return origins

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
