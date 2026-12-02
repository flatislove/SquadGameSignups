from __future__ import annotations

from dataclasses import dataclass
from typing import Any

from fastapi import Header, HTTPException, status

from backend.core.config import settings
from backend.core.db import parse_int_or_none


@dataclass(frozen=True)
class CurrentUser:
    id: int
    username: str | None = None
    first_name: str | None = None
    last_name: str | None = None
    is_superuser: bool = False


def is_superuser(user_id: int | None) -> bool:
    uid = parse_int_or_none(user_id)
    return uid is not None and uid in settings.SUPERUSER_IDS


async def get_current_user(
    x_user_id: str | None = Header(default=None),
    x_username: str | None = Header(default=None),
    x_first_name: str | None = Header(default=None),
) -> CurrentUser:
    """Базовый dependency-провайдер пользователя (при необходимости расширить проверкой Telegram initData / JWT)."""
    uid = parse_int_or_none(x_user_id)
    if uid is None:
        raise HTTPException(status_code=status.HTTP_401_UNAUTHORIZED, detail="Unauthorized")
    return CurrentUser(
        id=uid,
        username=x_username,
        first_name=x_first_name,
        is_superuser=is_superuser(uid),
    )


def map_user_dict(raw: dict[str, Any]) -> CurrentUser:
    uid = parse_int_or_none(raw.get("id"))
    if uid is None:
        raise HTTPException(status_code=status.HTTP_401_UNAUTHORIZED, detail="Unauthorized")
    return CurrentUser(
        id=uid,
        username=raw.get("username"),
        first_name=raw.get("first_name"),
        last_name=raw.get("last_name"),
        is_superuser=is_superuser(uid),
    )