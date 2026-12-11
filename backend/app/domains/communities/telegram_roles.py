from __future__ import annotations

import logging
from typing import Any, Literal

from aiogram.exceptions import TelegramBadRequest, TelegramForbiddenError

from backend.app.domains.communities.models import CommunityRole

logger = logging.getLogger(__name__)

TelegramGroupRole = Literal["creator", "administrator", "member"]
_ADMIN_ROLES = frozenset({CommunityRole.CREATOR, CommunityRole.ADMINISTRATOR})
_NON_MEMBER_STATUSES = frozenset({"left", "kicked", "banned"})


def _extract_member_status(member: object) -> str | None:
    if member is None:
        return None
    status = getattr(member, "status", None)
    if isinstance(status, str):
        cleaned = status.strip().lower()
        return cleaned or None
    if isinstance(member, dict):
        raw = member.get("status")
        if isinstance(raw, str):
            cleaned = raw.strip().lower()
            return cleaned or None
    return None


def _extract_is_member(member: object) -> bool:
    if isinstance(member, dict):
        value = member.get("is_member", True)
    else:
        value = getattr(member, "is_member", True)
    return value is not False


def map_member_to_community_role(member: object) -> CommunityRole | None:
    status = _extract_member_status(member)
    if not status or status in _NON_MEMBER_STATUSES:
        return None
    if status == CommunityRole.CREATOR.value:
        return CommunityRole.CREATOR
    if status == CommunityRole.ADMINISTRATOR.value:
        return CommunityRole.ADMINISTRATOR
    if status == CommunityRole.MEMBER.value:
        return CommunityRole.MEMBER
    if status == "restricted":
        return CommunityRole.MEMBER if _extract_is_member(member) else None
    return None


def normalize_telegram_role(status: str | CommunityRole | None) -> TelegramGroupRole | None:
    if isinstance(status, CommunityRole):
        value = status.value
    elif isinstance(status, str):
        value = status.strip().lower()
    else:
        value = None

    if value == CommunityRole.CREATOR.value:
        return "creator"
    if value == CommunityRole.ADMINISTRATOR.value:
        return "administrator"
    if value in {CommunityRole.MEMBER.value, "restricted"}:
        return "member"
    return None


def is_admin_telegram_role(role: TelegramGroupRole | CommunityRole | str | None) -> bool:
    if isinstance(role, CommunityRole):
        return role in _ADMIN_ROLES
    return normalize_telegram_role(role) in {"creator", "administrator"}


async def resolve_community_role(
    bot: Any | None,
    *,
    chat_id: int,
    tg_user_id: int,
) -> CommunityRole | None:
    if bot is None or not chat_id or tg_user_id <= 0:
        return None
    try:
        member = await bot.get_chat_member(chat_id=chat_id, user_id=tg_user_id)
    except (TelegramForbiddenError, TelegramBadRequest) as exc:
        logger.debug(
            "Telegram rejected get_chat_member for chat_id=%s tg_user_id=%s: %s",
            chat_id,
            tg_user_id,
            exc,
        )
        return None
    except Exception:
        logger.warning(
            "Unexpected error while resolving role for chat_id=%s tg_user_id=%s",
            chat_id,
            tg_user_id,
            exc_info=True,
        )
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
