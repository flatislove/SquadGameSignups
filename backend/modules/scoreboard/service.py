from __future__ import annotations

from datetime import datetime, timezone
import hashlib
from typing import Any

from backend.core.auth import CurrentUser
from backend.core.config import settings
from backend.core.db import parse_int_or_none
from backend.core.errors import ForbiddenError, NotFoundError
from backend.core.permissions import resolve_access_context
from backend.modules.games.repo import GamesRepo
from backend.modules.matches.repo import MatchesRepo
from backend.modules.scoreboard.repo import ScoreboardRepo
from backend.modules.scoreboard.schemas import ScoreboardBindSchema, ScoreboardRegisterSchema


def _hash_key(raw: str) -> str:
    salt = settings.SCOREBOARD_API_TOKEN or "scoreboard_salt"
    return hashlib.sha256(f"{salt}:{raw}".encode("utf-8")).hexdigest()


class ScoreboardService:
    def __init__(
        self,
        repo: ScoreboardRepo | None = None,
        games_repo: GamesRepo | None = None,
        matches_repo: MatchesRepo | None = None,
    ) -> None:
        self.repo = repo or ScoreboardRepo()
        self.games_repo = games_repo or GamesRepo()
        self.matches_repo = matches_repo or MatchesRepo()

    def _serialize(self, row: dict[str, Any], now: datetime) -> dict[str, Any]:
        last_seen_raw = row.get("last_seen_at")
        online = False
        if isinstance(last_seen_raw, str) and last_seen_raw:
            try:
                dt = datetime.fromisoformat(last_seen_raw.replace("Z", "+00:00"))
                if dt.tzinfo is None:
                    dt = dt.replace(tzinfo=timezone.utc)
                online = (now - dt).total_seconds() <= settings.SCOREBOARD_ONLINE_SECONDS
            except ValueError:
                online = False
        return {
            "id": str(row.get("id")),
            "name": row.get("name"),
            "is_enabled": bool(row.get("is_enabled", True)),
            "active_game_id": str(row["active_game_id"]) if row.get("active_game_id") else None,
            "last_seen_at": last_seen_raw,
            "online": online,
            "version": row.get("version", 0),
        }

    async def list_devices(self, active_game_id: str | None = None) -> list[dict[str, Any]]:
        now = datetime.now(timezone.utc)
        rows = await self.repo.list_devices(active_game_id=active_game_id)
        return [self._serialize(r, now) for r in rows]

    async def register_device(self, data: ScoreboardRegisterSchema) -> dict[str, Any]:
        now = datetime.now(timezone.utc)
        row = await self.repo.create_device(
            {
                "name": data.name.strip(),
                "device_key_hash": _hash_key(data.device_key),
                "is_enabled": True,
                "active_game_id": data.active_game_id,
                "last_seen_at": now.isoformat(),
            }
        )
        return self._serialize(row, now)

    async def heartbeat(self, scoreboard_id: str) -> dict[str, Any]:
        sb = await self.repo.get_device(scoreboard_id)
        if not sb:
            raise NotFoundError("Табло не найдено")
        now = datetime.now(timezone.utc)
        updated = await self.repo.update_device(scoreboard_id, {"last_seen_at": now.isoformat()})
        return self._serialize(updated or sb, now)

    async def bind_game(self, data: ScoreboardBindSchema, user: CurrentUser) -> dict[str, Any]:
        sb = await self.repo.get_device(data.scoreboard_id)
        if not sb:
            raise NotFoundError("Табло не найдено")
        game = await self.games_repo.get_game(data.game_id)
        if not game:
            raise NotFoundError("Игра не найдена")
        ctx = await resolve_access_context(user, parse_int_or_none(game.get("chat_id")))
        if not ctx.is_admin:
            raise ForbiddenError("Недостаточно прав для привязки табло")
        now = datetime.now(timezone.utc)
        updated = await self.repo.update_device(
            data.scoreboard_id,
            {"active_game_id": data.game_id, "last_seen_at": now.isoformat()},
        )
        return self._serialize(updated or sb, now)

    async def get_state(self, game_id: str | None = None, scoreboard_id: str | None = None) -> dict[str, Any]:
        target_game_id = game_id
        if not target_game_id and scoreboard_id:
            sb = await self.repo.get_device(scoreboard_id)
            if sb and sb.get("active_game_id"):
                target_game_id = str(sb["active_game_id"])

        if not target_game_id:
            return {
                "active": False,
                "poll_interval_seconds": settings.SCOREBOARD_POLL_INTERVAL_SECONDS,
                "game_id": None,
                "match_id": None,
                "team_a_score": 0,
                "team_b_score": 0,
            }

        matches = await self.matches_repo.list_matches(target_game_id)
        live = next((m for m in matches if str(m.get("match_status")) == "live"), None)
        current = live or (matches[-1] if matches else None)
        if not current:
            return {
                "active": False,
                "poll_interval_seconds": settings.SCOREBOARD_POLL_INTERVAL_SECONDS,
                "game_id": target_game_id,
                "match_id": None,
                "team_a_score": 0,
                "team_b_score": 0,
            }

        status_val = str(current.get("match_status") or "")
        show_screen = bool(current.get("show_score_on_screen", True))
        return {
            "active": status_val == "live" and show_screen,
            "poll_interval_seconds": settings.SCOREBOARD_POLL_INTERVAL_SECONDS,
            "game_id": target_game_id,
            "match_id": str(current["id"]),
            "match_status": status_val,
            "set_number": int(current.get("set_number") or 1),
            "team_a_id": str(current.get("team_a_id") or ""),
            "team_b_id": str(current.get("team_b_id") or ""),
            "team_a_score": int(current.get("team_a_score") or 0),
            "team_b_score": int(current.get("team_b_score") or 0),
        }