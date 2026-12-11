from __future__ import annotations

from datetime import datetime, time
from decimal import Decimal, InvalidOperation
from typing import Any
from uuid import UUID

from pydantic import BaseModel, ConfigDict, Field, field_validator, model_validator

from backend.app.domains.communities.models import CommunityRole

_ALLOWED_CHAT_TYPES = frozenset({"group", "supergroup", "channel", "private"})


def _normalize_chat_type(value: object) -> object:
    if isinstance(value, str):
        cleaned = value.strip().lower()
        if cleaned not in _ALLOWED_CHAT_TYPES:
            raise ValueError(
                f"chat_type must be one of {sorted(_ALLOWED_CHAT_TYPES)}"
            )
        return cleaned
    return value


def _parse_time_hhmm_or_hms(value: object) -> object:
    if value is None or isinstance(value, time):
        return value
    if isinstance(value, str):
        cleaned = value.strip()
        if not cleaned:
            return None
        parts = cleaned.split(":")
        if len(parts) == 2:
            cleaned = f"{cleaned}:00"
        return time.fromisoformat(cleaned)
    raise ValueError("Invalid time value")


def _format_time_hhmm(value: time | str | None) -> str | None:
    if value is None:
        return None
    if isinstance(value, time):
        return value.strftime("%H:%M")
    cleaned = value.strip()
    return cleaned[:5] if cleaned else None


def _parse_decimal_fee(value: object) -> Decimal:
    if value is None or value == "":
        return Decimal("0.00")
    if isinstance(value, bool):
        raise ValueError("default_entry_fee must be a numeric value")
    if isinstance(value, str):
        cleaned = value.strip().replace(",", ".")
        if not cleaned:
            return Decimal("0.00")
        value = cleaned
    try:
        dec = value if isinstance(value, Decimal) else Decimal(str(value))
    except (InvalidOperation, ValueError) as exc:
        raise ValueError("Invalid default_entry_fee value") from exc
    if dec.is_nan() or dec.is_infinite():
        raise ValueError("default_entry_fee must be a finite number")
    return dec.quantize(Decimal("0.01"))


def _normalize_decimal_number(value: Decimal | float | int | str | None) -> float | int:
    if value is None or value == "":
        return 0
    try:
        dec = value if isinstance(value, Decimal) else Decimal(str(value).replace(",", "."))
    except (InvalidOperation, ValueError):
        return 0
    if dec.is_nan() or dec.is_infinite():
        return 0
    if dec == dec.to_integral_value():
        return int(dec)
    return float(dec)


class CommunityCreateRequest(BaseModel):
    model_config = ConfigDict(str_strip_whitespace=True)

    chat_id: int = Field(..., ne=0)
    chat_type: str = Field(default="group", min_length=1, max_length=32)
    title: str = Field(..., min_length=1, max_length=128)

    @field_validator("chat_type", mode="before")
    @classmethod
    def _validate_chat_type(cls, v: object) -> object:
        return _normalize_chat_type(v)


class CommunityUpdateRequest(BaseModel):
    model_config = ConfigDict(str_strip_whitespace=True)

    title: str | None = Field(default=None, min_length=1, max_length=128)
    is_active: bool | None = None


class TelegramGroupUpsertIn(BaseModel):
    model_config = ConfigDict(str_strip_whitespace=True)

    telegram_chat_id: int = Field(..., ne=0)
    title: str = Field(..., min_length=1, max_length=128)
    chat_type: str = Field(default="group", max_length=32)

    @field_validator("chat_type", mode="before")
    @classmethod
    def _validate_chat_type(cls, v: object) -> object:
        return _normalize_chat_type(v)


class CommunityResponse(BaseModel):
    model_config = ConfigDict(from_attributes=True, str_strip_whitespace=True)

    id: UUID
    chat_id: int
    chat_type: str
    title: str
    is_active: bool
    created_at: datetime
    updated_at: datetime


class AccessibleCommunityResponse(CommunityResponse):
    role: CommunityRole


class CommunityPresetUpsertRequest(BaseModel):
    model_config = ConfigDict(str_strip_whitespace=True)

    id: UUID | str | None = None
    community_id: UUID | None = None
    name: str | None = Field(default=None, min_length=1, max_length=128)
    default_player_limit: int = Field(default=18, ge=1, le=100)
    default_entry_fee: Decimal = Field(default=Decimal("0.00"), ge=Decimal("0.00"))
    default_start_time: time | None = time(19, 0)
    default_end_time: time | None = time(22, 0)
    default_venue_id: UUID | None = None
    game_day_weekday: int | None = Field(default=None, ge=0, le=6)
    organizer_name: str = Field(default="", max_length=128)
    payment_details: str = Field(default="", max_length=512)
    use_scoreboard: bool = False
    settings: dict[str, Any] = Field(default_factory=dict)
    is_default: bool = True

    @field_validator("name", mode="before")
    @classmethod
    def _normalize_name(cls, v: object) -> object:
        if isinstance(v, str) and not v.strip():
            return None
        return v

    @field_validator("default_start_time", "default_end_time", mode="before")
    @classmethod
    def _validate_time_fields(cls, v: object) -> object:
        return _parse_time_hhmm_or_hms(v)

    @field_validator("default_entry_fee", mode="before")
    @classmethod
    def _validate_entry_fee(cls, v: object) -> Decimal:
        return _parse_decimal_fee(v)

    @field_validator("settings", mode="before")
    @classmethod
    def _validate_settings(cls, v: object) -> dict[str, Any]:
        return dict(v) if isinstance(v, dict) else {}

    @model_validator(mode="after")
    def _validate_time_range_and_settings(self) -> CommunityPresetUpsertRequest:
        if (
            self.default_start_time is not None
            and self.default_end_time is not None
            and self.default_end_time <= self.default_start_time
        ):
            raise ValueError("default_end_time must be greater than default_start_time")

        merged = dict(self.settings)
        if "use_scoreboard" in merged:
            self.use_scoreboard = bool(merged["use_scoreboard"])
        merged["use_scoreboard"] = bool(self.use_scoreboard)
        self.settings = merged
        return self


class CommunityPresetResponse(BaseModel):
    model_config = ConfigDict(from_attributes=True)

    id: UUID
    community_id: UUID
    name: str
    default_player_limit: int
    default_entry_fee: float | int
    default_start_time: str | None
    default_end_time: str | None
    default_venue_id: UUID | None = None
    game_day_weekday: int | None = None
    organizer_name: str = ""
    payment_details: str = ""
    use_scoreboard: bool = False
    settings: dict[str, Any] = Field(default_factory=dict)
    is_default: bool = True

    @model_validator(mode="before")
    @classmethod
    def _from_orm_or_dict(cls, obj: object) -> Any:
        if isinstance(obj, dict):
            raw = dict(obj)
        else:
            raw = {
                "id": getattr(obj, "id"),
                "community_id": getattr(obj, "community_id"),
                "name": getattr(obj, "name", "Основной пресет") or "Основной пресет",
                "default_player_limit": getattr(obj, "default_player_limit", 18),
                "default_entry_fee": getattr(obj, "default_entry_fee", 0),
                "default_start_time": getattr(obj, "default_start_time", None),
                "default_end_time": getattr(obj, "default_end_time", None),
                "default_venue_id": getattr(obj, "default_venue_id", None),
                "game_day_weekday": getattr(obj, "game_day_weekday", None),
                "organizer_name": getattr(obj, "organizer_name", "") or "",
                "payment_details": getattr(obj, "payment_details", "") or "",
                "use_scoreboard": getattr(obj, "use_scoreboard", False),
                "settings": getattr(obj, "settings", None) or {},
                "is_default": bool(getattr(obj, "is_default", True)),
            }

        settings_dict = dict(raw.get("settings") or {})
        raw_use_scoreboard = raw.get("use_scoreboard")
        if isinstance(raw_use_scoreboard, bool):
            use_scoreboard = raw_use_scoreboard
        elif isinstance(settings_dict.get("use_scoreboard"), bool):
            use_scoreboard = settings_dict["use_scoreboard"]
        else:
            use_scoreboard = bool(
                raw_use_scoreboard
                if raw_use_scoreboard is not None
                else settings_dict.get("use_scoreboard", False)
            )
        settings_dict["use_scoreboard"] = use_scoreboard

        raw["default_entry_fee"] = _normalize_decimal_number(raw.get("default_entry_fee"))
        raw["default_start_time"] = _format_time_hhmm(raw.get("default_start_time"))
        raw["default_end_time"] = _format_time_hhmm(raw.get("default_end_time"))
        raw["use_scoreboard"] = use_scoreboard
        raw["settings"] = settings_dict
        return raw
