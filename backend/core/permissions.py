from __future__ import annotations

from dataclasses import dataclass, field
import logging
from typing import Any

from fastapi import Depends, HTTPException, status

from backend.core.auth import get_current_user, is_superuser, verify_chat_admin
from backend.core.db import get_db


ROLE_PLAYER = "player"
ROLE_STATS = "stats"
ROLE_ADMIN = "admin"
ROLE_OWNER = "owner"
ROLE_SUPERUSER = "superuser"

VALID_ROLES: frozenset[str] = frozenset(
    {ROLE_PLAYER, ROLE_STATS, ROLE_ADMIN, ROLE_OWNER, ROLE_SUPERUSER}
)
ADMIN_ROLES: frozenset[str] = frozenset({ROLE_SUPERUSER, ROLE_OWNER, ROLE_ADMIN})
STATS_ROLES: frozenset[str] = frozenset({ROLE_SUPERUSER, ROLE_OWNER, ROLE_ADMIN, ROLE_STATS})

logger = logging.getLogger(__name__)


@dataclass(frozen=True)
class AccessContext:
    user_id: int
    roles: frozenset[str] = field(default_factory=lambda: frozenset({ROLE_PLAYER}))
    chat_id: int | None = None
    game_id: str | None = None
    player_id: str | int | None = None

    @property
    def is_superuser(self) -> bool:
        return ROLE_SUPERUSER in self.roles

    @property
    def is_owner(self) -> bool:
        return ROLE_OWNER in self.roles

    @property
    def is_admin(self) -> bool:
        return bool(self.roles & ADMIN_ROLES)

    @property
    def is_stats(self) -> bool:
        return bool(self.roles & STATS_ROLES)

    def to_dict(self) -> dict[str, Any]:
        return {
            "user_id": self.user_id,
            "chat_id": self.chat_id,
            "game_id": self.game_id,
            "player_id": self.player_id,
            "roles": sorted(self.roles),
            "is_superuser": self.is_superuser,
            "is_owner": self.is_owner,
            "is_admin": self.is_admin,
            "is_stats": self.is_stats,
        }


def _to_int_or_none(value: Any) -> int | None:
    if value is None or isinstance(value, bool):
        return None
    try:
        return int(str(value).strip())
    except (TypeError, ValueError):
        return None


def _extract_user_id(current_user: dict[str, Any]) -> int:
    for key in ("telegram_id", "user_id", "id"):
        parsed = _to_int_or_none(current_user.get(key))
        if parsed is not None:
            return parsed
    raise HTTPException(
        status_code=status.HTTP_401_UNAUTHORIZED,
        detail="Не удалось определить пользователя",
    )


def _resolve_bot_instance() -> Any:
    try:
        from backend.core.telegram_gateway import telegram_gateway

        bot = getattr(telegram_gateway, "bot", None)
        if bot is not None:
            return bot
    except Exception:
        pass

    try:
        import backend.main as main_mod

        return getattr(main_mod, "bot", None)
    except Exception:
        return None


async def _check_telegram_chat_admin(chat_id: int, user_id: int) -> bool:
    if is_superuser(user_id):
        return True
    bot = _resolve_bot_instance()
    if bot is None:
        return False
    try:
        return await verify_chat_admin(bot=bot, chat_id=int(chat_id), user_id=int(user_id))
    except Exception as exc:
        logger.debug("Failed to verify chat admin via bot for chat=%s user=%s: %s", chat_id, user_id, exc)
        return False


async def _fetch_game(game_id: str) -> dict[str, Any] | None:
    db = get_db()
    res = db.table("games").select("*").eq("id", game_id).limit(1).execute()
    rows = getattr(res, "data", None) or []
    return rows[0] if rows else None


async def _fetch_group(chat_id: int) -> dict[str, Any] | None:
    db = get_db()
    res = db.table("groups").select("*").eq("chat_id", chat_id).limit(1).execute()
    rows = getattr(res, "data", None) or []
    if rows:
        return rows[0]
    res_alt = db.table("groups").select("*").eq("id", chat_id).limit(1).execute()
    rows_alt = getattr(res_alt, "data", None) or []
    return rows_alt[0] if rows_alt else None


def _id_in_list(value: Any, user_id: int) -> bool:
    if not isinstance(value, list):
        return False
    return any(str(item) == str(user_id) for item in value)


async def _fetch_db_chat_roles(chat_id: int, user_id: int) -> set[str]:
    roles: set[str] = set()
    db = get_db()
    try:
        res = (
            db.table("chat_user_roles")
            .select("role")
            .eq("chat_id", int(chat_id))
            .eq("user_id", int(user_id))
            .execute()
        )
        for row in getattr(res, "data", None) or []:
            raw_role = str(row.get("role") or "").strip().lower()
            if raw_role in VALID_ROLES:
                roles.add(raw_role)
    except Exception as exc:
        logger.debug("Failed to read chat_user_roles for chat=%s user=%s: %s", chat_id, user_id, exc)
    return roles


async def _fetch_group_roles(chat_id: int, user_id: int) -> set[str]:
    roles: set[str] = set()
    group = await _fetch_group(chat_id)

    if group:
        owner_id = group.get("owner_id") or group.get("created_by")
        if owner_id is not None and str(owner_id) == str(user_id):
            roles.add(ROLE_OWNER)

        for field_name in ("admin_user_ids", "admins", "organizer_ids"):
            if _id_in_list(group.get(field_name), user_id):
                roles.add(ROLE_ADMIN)

        for field_name in ("stats_user_ids", "stat_keepers", "judges", "referees"):
            if _id_in_list(group.get(field_name), user_id):
                roles.add(ROLE_STATS)

    roles |= await _fetch_db_chat_roles(chat_id=chat_id, user_id=user_id)

    if await _check_telegram_chat_admin(chat_id=chat_id, user_id=user_id):
        roles.add(ROLE_ADMIN)

    return roles


async def resolve_access_context(
    user_id: int,
    chat_id: int | None = None,
    game_id: str | None = None,
    player_id: str | int | None = None,
) -> AccessContext:
    roles: set[str] = {ROLE_PLAYER}
    resolved_chat_id: int | None = _to_int_or_none(chat_id)

    if is_superuser(user_id):
        roles.add(ROLE_SUPERUSER)

    if game_id is not None:
        game = await _fetch_game(game_id)
        if not game:
            raise HTTPException(
                status_code=status.HTTP_404_NOT_FOUND,
                detail="Игра не найдена",
            )

        game_chat_id = _to_int_or_none(game.get("chat_id") if game.get("chat_id") is not None else game.get("group_id"))
        if resolved_chat_id is not None and game_chat_id is not None and resolved_chat_id != game_chat_id:
            raise HTTPException(
                status_code=status.HTTP_400_BAD_REQUEST,
                detail="Игра не принадлежит указанной группе",
            )
        if game_chat_id is not None:
            resolved_chat_id = game_chat_id

        for field_name in ("stats_user_ids", "stat_keepers", "judge_ids", "referee_ids"):
            if _id_in_list(game.get(field_name), user_id):
                roles.add(ROLE_STATS)

        for field_name in ("admin_user_ids", "organizer_ids"):
            if _id_in_list(game.get(field_name), user_id):
                roles.add(ROLE_ADMIN)

    if resolved_chat_id is not None:
        roles |= await _fetch_group_roles(resolved_chat_id, user_id)

    return AccessContext(
        user_id=user_id,
        roles=frozenset(roles),
        chat_id=resolved_chat_id,
        game_id=game_id,
        player_id=player_id,
    )


async def build_user_context_payload(user_id: int) -> dict[str, Any]:
    db = get_db()
    res = db.table("groups").select("*").execute()
    groups = getattr(res, "data", None) or []

    global_superuser = is_superuser(user_id)
    chats_payload: list[dict[str, Any]] = []

    for grp in groups:
        cid = _to_int_or_none(grp.get("chat_id") if grp.get("chat_id") is not None else grp.get("id"))
        if cid is None:
            continue
        group_roles = await _fetch_group_roles(cid, user_id)
        if global_superuser:
            group_roles.add(ROLE_SUPERUSER)
        group_roles.add(ROLE_PLAYER)

        is_owner = ROLE_OWNER in group_roles
        is_admin = bool(group_roles & ADMIN_ROLES)
        is_stats = bool(group_roles & STATS_ROLES)

        if is_admin or is_stats or is_owner or global_superuser:
            chats_payload.append(
                {
                    "chat_id": cid,
                    "title": grp.get("title") or grp.get("group_title") or grp.get("chat_title") or f"Группа {cid}",
                    "roles": sorted(group_roles),
                    "is_owner": is_owner,
                    "is_admin": is_admin,
                    "is_stats": is_stats,
                }
            )

    return {
        "user_id": user_id,
        "is_superuser": global_superuser,
        "chats": chats_payload,
    }


def require_chat_admin(chat_id_param: str = "chat_id"):
    async def dependency(
        current_user: dict[str, Any] = Depends(get_current_user),
        **kwargs: Any,
    ) -> AccessContext:
        user_id = _extract_user_id(current_user)
        raw_chat_id = kwargs.get(chat_id_param)
        chat_id = _to_int_or_none(raw_chat_id)
        ctx = await resolve_access_context(user_id=user_id, chat_id=chat_id)
        if not ctx.is_admin:
            raise HTTPException(
                status_code=status.HTTP_403_FORBIDDEN,
                detail="Недостаточно прав администратора группы",
            )
        return ctx

    return dependency


def require_game_organizer(game_id_param: str = "game_id"):
    async def dependency(
        current_user: dict[str, Any] = Depends(get_current_user),
        **kwargs: Any,
    ) -> AccessContext:
        user_id = _extract_user_id(current_user)
        game_id = kwargs.get(game_id_param)
        if not game_id:
            raise HTTPException(
                status_code=status.HTTP_400_BAD_REQUEST,
                detail="Не указан идентификатор игры",
            )
        ctx = await resolve_access_context(user_id=user_id, game_id=str(game_id))
        if not ctx.is_admin:
            raise HTTPException(
                status_code=status.HTTP_403_FORBIDDEN,
                detail="Недостаточно прав для управления игрой",
            )
        return ctx

    return dependency


def require_stats_access(game_id_param: str = "game_id"):
    async def dependency(
        current_user: dict[str, Any] = Depends(get_current_user),
        **kwargs: Any,
    ) -> AccessContext:
        user_id = _extract_user_id(current_user)
        game_id = kwargs.get(game_id_param)
        if not game_id:
            raise HTTPException(
                status_code=status.HTTP_400_BAD_REQUEST,
                detail="Не указан идентификатор игры",
            )
        ctx = await resolve_access_context(user_id=user_id, game_id=str(game_id))
        if not ctx.is_stats:
            raise HTTPException(
                status_code=status.HTTP_403_FORBIDDEN,
                detail="Недостаточно прав для ведения статистики или счёта",
            )
        return ctx

    return dependency


def assert_self_or_admin(ctx: AccessContext, target_user_id: str | int | None) -> None:
    if ctx.is_admin:
        return
    if target_user_id is None or str(target_user_id) != str(ctx.user_id):
        raise HTTPException(
            status_code=status.HTTP_403_FORBIDDEN,
            detail="Доступ разрешён только к собственному профилю или данным",
        )