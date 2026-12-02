from __future__ import annotations

from typing import Any

from pydantic import BaseModel, Field, field_validator

ALLOWED_GENDERS = ("male", "female", "unknown")
ALLOWED_PAYMENT_STATUSES = ("unpaid", "pending", "approved", "rejected")


def _reject_bool_int(value: Any, field_name: str) -> int | None:
    if value is None:
        return None
    if isinstance(value, bool):
        raise ValueError(f"{field_name} must be an integer, not boolean")
    return int(value)


def _normalize_gender(raw: str | None) -> str:
    val = (raw or "").strip().lower()
    if val in ("male", "м"):
        return "male"
    if val in ("female", "ж"):
        return "female"
    if val == "unknown":
        return "unknown"
    raise ValueError("Пол обязателен (male/female/unknown)")


def _normalize_payment_status(raw: str | None) -> str | None:
    if raw is None:
        return None
    val = str(raw).strip().lower()
    if not val:
        return None
    if val not in ALLOWED_PAYMENT_STATUSES:
        raise ValueError("Некорректный payment_status")
    return val


def _clean_optional_username(raw: str | None) -> str | None:
    if not raw:
        return None
    cleaned = str(raw).strip().lstrip("@")
    return cleaned or None


def _resolve_effective_payment_status(
    payment_status: str | None,
    is_paid: bool | None,
    default: str | None = None,
) -> str | None:
    if payment_status is not None:
        return payment_status
    if is_paid is True:
        return "approved"
    if is_paid is False:
        return "unpaid"
    return default


class SignupSchema(BaseModel):
    game_id: str = Field(min_length=1, max_length=128)

    @field_validator("game_id")
    @classmethod
    def validate_game_id(cls, v: str) -> str:
        cleaned = (v or "").strip()
        if not cleaned:
            raise ValueError("game_id обязателен")
        return cleaned


class PlayerCreateOrUpdateSchema(BaseModel):
    name: str = Field(min_length=1, max_length=256)
    gender: str = Field(min_length=1, max_length=32)
    chat_id: int | None = None
    telegram_id: int | None = None
    telegram_username: str | None = Field(default=None, max_length=128)

    @field_validator("chat_id")
    @classmethod
    def validate_chat_id(cls, v: Any) -> int | None:
        return _reject_bool_int(v, "chat_id")

    @field_validator("telegram_id")
    @classmethod
    def validate_telegram_id(cls, v: Any) -> int | None:
        return _reject_bool_int(v, "telegram_id")

    @field_validator("name")
    @classmethod
    def validate_name(cls, v: str) -> str:
        cleaned = (v or "").strip()
        if not cleaned:
            raise ValueError("Имя обязательно")
        return cleaned

    @field_validator("gender")
    @classmethod
    def validate_gender(cls, v: str) -> str:
        return _normalize_gender(v)

    @field_validator("telegram_username")
    @classmethod
    def clean_username(cls, v: str | None) -> str | None:
        return _clean_optional_username(v)


class AdminAddSignupSchema(BaseModel):
    game_id: str = Field(min_length=1, max_length=128)
    player_id: str | None = Field(default=None, max_length=128)
    name: str | None = Field(default=None, max_length=256)
    gender: str | None = Field(default=None, max_length=32)
    telegram_id: int | None = None
    telegram_username: str | None = Field(default=None, max_length=128)
    is_paid: bool = False
    payment_status: str | None = Field(default=None, max_length=32)

    @field_validator("game_id")
    @classmethod
    def validate_game_id(cls, v: str) -> str:
        cleaned = (v or "").strip()
        if not cleaned:
            raise ValueError("game_id обязателен")
        return cleaned

    @field_validator("player_id")
    @classmethod
    def clean_player_id(cls, v: str | None) -> str | None:
        if v is None:
            return None
        cleaned = v.strip()
        return cleaned or None

    @field_validator("name")
    @classmethod
    def clean_name(cls, v: str | None) -> str | None:
        if v is None:
            return None
        cleaned = v.strip()
        return cleaned or None

    @field_validator("telegram_id")
    @classmethod
    def validate_telegram_id(cls, v: Any) -> int | None:
        return _reject_bool_int(v, "telegram_id")

    @field_validator("gender")
    @classmethod
    def validate_optional_gender(cls, v: str | None) -> str | None:
        if v is None or not str(v).strip():
            return None
        return _normalize_gender(v)

    @field_validator("telegram_username")
    @classmethod
    def clean_optional_username(cls, v: str | None) -> str | None:
        return _clean_optional_username(v)

    @field_validator("payment_status")
    @classmethod
    def validate_payment_status(cls, v: str | None) -> str | None:
        return _normalize_payment_status(v)

    def effective_payment_status(self) -> str:
        resolved = _resolve_effective_payment_status(
            self.payment_status,
            self.is_paid,
            default="unpaid",
        )
        return resolved or "unpaid"


class TogglePaySchema(BaseModel):
    is_paid: bool | None = None
    payment_status: str | None = Field(default=None, max_length=32)

    @field_validator("payment_status")
    @classmethod
    def validate_payment_status(cls, v: str | None) -> str | None:
        return _normalize_payment_status(v)

    def effective_payment_status(self) -> str | None:
        return _resolve_effective_payment_status(
            self.payment_status,
            self.is_paid,
            default=None,
        )


class AdminRemoveSignupSchema(BaseModel):
    refund_to_deposit: bool | None = None
    return_to_deposit: bool | None = None

    def should_refund_to_deposit(self) -> bool:
        return bool(self.refund_to_deposit) or bool(self.return_to_deposit)