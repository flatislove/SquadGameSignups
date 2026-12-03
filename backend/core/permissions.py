from __future__ import annotations

from dataclasses import dataclass

from backend.core.auth import CurrentUser, is_superuser
from backend.core.db import db_exec, get_db
from backend.core.telegram import get_group_member_role


@dataclass(frozen=True)
class AccessContext:
    user_id: int
    chat_id: int | None = None
    role: str = "member"
    tg_status: str | None = None
    is_superuser: bool = False
    is_owner: bool = False
    is_admin: bool = False
    is_stats: bool = False


async def resolve_access_context(user: CurrentUser, chat_id: int | None) -> AccessContext:
    if is_superuser(user.id):
        return AccessContext(
            user_id=user.id,
            chat_id=chat_id,
            role="admin",
            tg_status=None,
            is_superuser=True,
            is_owner=True,
            is_admin=True,
            is_stats=True,
        )

    if chat_id is None:
        return AccessContext(user_id=user.id, chat_id=None, role="member")

    db = get_db()
    group_res, roles_res = await db_exec(
        lambda: (
            db.table("groups").select("chat_id, owner_id").eq("chat_id", chat_id).limit(1).execute(),
            db.table("chat_user_roles")
            .select("role")
            .eq("chat_id", chat_id)
            .eq("user_id", user.id)
            .execute(),
        )
    )

    tg_role = "member"
    tg_status: str | None = None
    try:
        tg_info = await get_group_member_role(chat_id=chat_id, user_id=user.id)
        tg_role = str(tg_info.get("role") or "member").strip().lower()
        tg_status = tg_info.get("status")
    except Exception:
        tg_role = "member"
        tg_status = None

    is_owner_db = bool(
        group_res.data and str(group_res.data[0].get("owner_id") or "") == str(user.id)
    )
    is_owner = is_owner_db or (tg_role == "owner") or (tg_status == "creator")

    roles = {str(r.get("role") or "").strip().lower() for r in (roles_res.data or [])}
    is_admin = (
        is_owner
        or ("owner" in roles)
        or ("admin" in roles)
        or (tg_role == "admin")
        or (tg_status == "administrator")
    )
    is_stats = is_admin or ("stats" in roles)

    if is_owner:
        effective_role = "owner"
    elif is_admin:
        effective_role = "admin"
    elif "stats" in roles:
        effective_role = "stats"
    elif tg_role in {"moderator", "captain"}:
        effective_role = tg_role
    elif tg_role == "guest":
        effective_role = "guest"
    else:
        effective_role = "member"

    return AccessContext(
        user_id=user.id,
        chat_id=chat_id,
        role=effective_role,
        tg_status=tg_status,
        is_owner=is_owner,
        is_admin=is_admin,
        is_stats=is_stats,
    )