from pydantic import BaseModel, field_validator

ALLOWED_GENDERS = ("male", "female", "unknown")


def _normalize_gender(raw: str | None) -> str:
    val = (raw or "").strip().lower()
    if val in ("male", "м"):
        return "male"
    if val in ("female", "ж"):
        return "female"
    if val == "unknown":
        return "unknown"
    raise ValueError("Пол обязателен (male/female/unknown)")


class SignupSchema(BaseModel):
    game_id: str


class PlayerCreateOrUpdateSchema(BaseModel):
    name: str
    gender: str
    chat_id: int | None = None
    telegram_id: int | None = None
    telegram_username: str | None = None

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
        if not v:
            return None
        cleaned = v.strip().lstrip("@")
        return cleaned or None


class AdminAddSignupSchema(BaseModel):
    game_id: str
    player_id: str | None = None
    name: str | None = None
    gender: str | None = None
    telegram_id: int | None = None
    telegram_username: str | None = None
    is_paid: bool = False
    payment_status: str | None = None

    @field_validator("gender")
    @classmethod
    def validate_optional_gender(cls, v: str | None) -> str | None:
        if v is None or not str(v).strip():
            return None
        return _normalize_gender(v)

    @field_validator("telegram_username")
    @classmethod
    def clean_optional_username(cls, v: str | None) -> str | None:
        if not v:
            return None
        cleaned = v.strip().lstrip("@")
        return cleaned or None


class TogglePaySchema(BaseModel):
    is_paid: bool | None = None
    payment_status: str | None = None