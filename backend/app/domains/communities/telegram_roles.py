from __future__ import annotations

from typing import Any, Literal

from aiogram.exceptions import TelegramBadRequest, TelegramForbiddenError

from backend.app.domains.communities.models import CommunityRole

TelegramGroupRole = Literal["creator", "administrator", "member"]


def map_member_to_community_role(member: object) -> CommunityRole | None:
    status = getattr(member, "status", None)
    if status == "creator":
        return CommunityRole.CREATOR
    if status == "administrator":
        return CommunityRole.ADMINISTRATOR
    if status == "member":
        return CommunityRole.MEMBER
    if status == "restricted":
        is_member = getattr(member, "is_member", True)
        return CommunityRole.MEMBER if is_member is not False else None
    return None


def normalize_telegram_role(status: str | CommunityRole | None) -> TelegramGroupRole | None:
    value = status.value if isinstance(status, CommunityRole) else status
    if value == "creator":
        return "creator"
    if value == "administrator":
        return "administrator"
    if value in ("member", "restricted"):
        return "member"
    return None


def is_admin_telegram_role(role: TelegramGroupRole | CommunityRole | str | None) -> bool:
    normalized = normalize_telegram_role(role)
    return normalized in ("creator", "administrator")


async def resolve_community_role(
    bot: Any | None,
    *,
    chat_id: int,
    tg_user_id: int,
) -> CommunityRole | None:
    if bot is None:
        return None
    try:
        member = await bot.get_chat_member(chat_id=chat_id, user_id=tg_user_id)
    except (TelegramForbiddenError, TelegramBadRequest):
        return None
    except Exception:
        return None
    return map_member_to_community_role(member)


async def resolve_telegram_group_role(
    bot: Any | None,
    *,
    chat_id: int,
    tg_user_id: int,
) -> TelegramGroupRole | None:
    role = await resolve_community_role(bot, chat_id=chat_id, tg_user_id=tg_user_id)
    return normalize_telegram_role(role)
