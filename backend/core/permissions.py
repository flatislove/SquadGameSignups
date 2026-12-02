from __future__ import annotations

from dataclasses import dataclass

from backend.core.auth import CurrentUser, is_superuser
from backend.core.db import db_exec, get_db


@dataclass(frozen=True)
class AccessContext:
    user_id: int
    chat_id: int | None = None
    is_superuser: bool = False
    is_owner: bool = False
    is_admin: bool = False
    is_stats: bool = False


async def resolve_access_context(user: CurrentUser, chat_id: int | None) -> AccessContext:
    if is_superuser(user.id):
        return AccessContext(
            user_id=user.id,
            chat_id=chat_id,
            is_superuser=True,
            is_owner=True,
            is_admin=True,
            is_stats=True,
        )

    if chat_id is None:
        return AccessContext(user_id=user.id, chat_id=None)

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

    is_owner = False
    if group_res.data and str(group_res.data[0].get("owner_id") or "") == str(user.id):
        is_owner = True

    roles = {str(r.get("role") or "").strip().lower() for r in (roles_res.data or [])}
    is_admin = is_owner or ("owner" in roles) or ("admin" in roles)
    is_stats = is_admin or ("stats" in roles)

    return AccessContext(
        user_id=user.id,
        chat_id=chat_id,
        is_owner=is_owner,
        is_admin=is_admin,
        is_stats=is_stats,
    )