from __future__ import annotations

import asyncio
import logging
from typing import Any

from fastapi import APIRouter, Depends, FastAPI

from backend.api.day_lifecycle import router as day_lifecycle_router
from backend.api.day_report import router as day_report_router
from backend.api.match_live import router as match_live_router
from backend.api.reports import router as reports_router
from backend.api.scoreboard import router as scoreboard_router
from backend.core.auth import get_current_user, is_superuser
from backend.core.db import get_db
from backend.modules.announcements.api import router as announcements_router
from backend.modules.gameplay.api import router as gameplay_router
from backend.modules.groups.api import router as groups_router
from backend.modules.lineup_balance.router import router as lineup_balance_router
from backend.modules.payments.api import router as payments_router
from backend.modules.signups.api import router as signups_router
from backend.modules.venues.api import router as venues_router

logger = logging.getLogger(__name__)
router = APIRouter(prefix="/api/me", tags=["me"])


def _load_user_chat_contexts_sync(user_id: int | None) -> list[dict[str, Any]]:
    if user_id is None:
        return []
    db = get_db()
    chats_by_id: dict[str, dict[str, Any]] = {}

    try:
        groups_res = db.table("groups").select("chat_id, title, owner_id").execute()
        for g in groups_res.data or []:
            raw_chat_id = g.get("chat_id")
            if raw_chat_id is None:
                continue
            cid_str = str(raw_chat_id)
            is_owner = str(g.get("owner_id") or "") == str(user_id)
            roles = ["owner", "admin", "stats", "player"] if is_owner else ["player"]
            chats_by_id[cid_str] = {
                "chat_id": raw_chat_id,
                "title": g.get("title") or f"Группа {cid_str}",
                "is_owner": is_owner,
                "is_admin": is_owner,
                "is_stats": is_owner,
                "roles": roles,
            }
    except Exception as exc:
        logger.warning("Failed to load groups in /api/me/context: %s", exc)

    try:
        roles_res = (
            db.table("chat_user_roles")
            .select("chat_id, role")
            .eq("user_id", int(user_id))
            .execute()
        )
        for row in roles_res.data or []:
            raw_chat_id = row.get("chat_id")
            if raw_chat_id is None:
                continue
            cid_str = str(raw_chat_id)
            role = str(row.get("role") or "player").strip().lower()
            entry = chats_by_id.setdefault(
                cid_str,
                {
                    "chat_id": raw_chat_id,
                    "title": f"Группа {cid_str}",
                    "is_owner": False,
                    "is_admin": False,
                    "is_stats": False,
                    "roles": ["player"],
                },
            )
            if role not in entry["roles"]:
                entry["roles"].append(role)
            if role == "owner":
                entry["is_owner"] = True
                entry["is_admin"] = True
                entry["is_stats"] = True
            elif role == "admin":
                entry["is_admin"] = True
                entry["is_stats"] = True
            elif role == "stats":
                entry["is_stats"] = True
    except Exception as exc:
        logger.warning("Failed to load chat_user_roles in /api/me/context: %s", exc)

    return list(chats_by_id.values())


async def _load_user_chat_contexts(user_id: int | None) -> list[dict[str, Any]]:
    return await asyncio.to_thread(_load_user_chat_contexts_sync, user_id)


@router.get("/context")
async def get_my_context(user: dict = Depends(get_current_user)):
    """Returns user info, roles, and chat contexts for Two-Entry Web App."""
    raw_id = user.get("id")
    user_id: int | None = None
    if raw_id is not None and not isinstance(raw_id, bool):
        try:
            user_id = int(raw_id)
        except (TypeError, ValueError):
            user_id = None

    super_flag = is_superuser(user_id)
    chats = await _load_user_chat_contexts(user_id)

    return {
        "id": user_id if user_id is not None else raw_id,
        "first_name": user.get("first_name"),
        "last_name": user.get("last_name"),
        "username": user.get("username"),
        "is_superuser": super_flag,
        "chats": chats,
    }


def register_all_routers(app: FastAPI) -> None:
    if getattr(app.state, "_routers_registered", False):
        return

    app.include_router(router)
    app.include_router(groups_router)
    app.include_router(announcements_router)
    app.include_router(day_lifecycle_router)
    app.include_router(day_report_router)
    app.include_router(signups_router)
    app.include_router(payments_router)
    app.include_router(venues_router)
    app.include_router(gameplay_router)
    app.include_router(lineup_balance_router)
    app.include_router(match_live_router)
    app.include_router(reports_router)
    app.include_router(scoreboard_router)

    app.state._routers_registered = True
    logger.info("Registered all API routers")