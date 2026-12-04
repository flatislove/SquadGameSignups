from __future__ import annotations

from datetime import datetime, timezone
from typing import Any

from backend.core.auth import CurrentUser
from backend.core.db import db_exec, get_db, parse_int_or_none
from backend.core.errors import ConflictError, ForbiddenError, NotFoundError
from backend.core.permissions import resolve_access_context
from backend.modules.games.repo import AnnouncementsRepo, GamesRepo
from backend.modules.games.schemas import GameCreateSchema, SignupCreateSchema

__all__ = ["GamesService", "AnnouncementsService"]

ACTIVE_SIGNUP_STATUSES = {"confirmed", "reserve"}


def _normalize_reminders(reminders: list[dict[str, Any]] | None) -> list[dict[str, str]]:
    if not isinstance(reminders, list):
        return []
    result: list[dict[str, str]] = []
    for item in reminders:
        if not isinstance(item, dict):
            continue
        day = str(item.get("day") or "").strip()
        time_val = str(item.get("time") or "").strip()
        if day or time_val:
            result.append({"day": day, "time": time_val})
    return result


class GamesService:
    def __init__(self, repo: GamesRepo | None = None) -> None:
        self.repo = repo or GamesRepo()

    async def _enrich_games_with_signups(self, games: list[dict[str, Any]]) -> list[dict[str, Any]]:
        if not games:
            return []

        game_ids = [str(g["id"]) for g in games if g.get("id") is not None]
        if not game_ids:
            return games

        db = get_db()

        def _query_with_chat():
            return (
                db.table("signups")
                .select(
                    "id, game_id, player_id, signup_status, payment_status, created_at, "
                    "players(id, name, telegram_id, telegram_username, chat_id)"
                )
                .in_("game_id", game_ids)
                .order("created_at")
                .execute()
            )

        def _query_without_chat():
            return (
                db.table("signups")
                .select(
                    "id, game_id, player_id, signup_status, payment_status, created_at, "
                    "players(id, name, telegram_id, telegram_username)"
                )
                .in_("game_id", game_ids)
                .order("created_at")
                .execute()
            )

        try:
            res = await db_exec(_query_with_chat)
        except Exception:
            res = await db_exec(_query_without_chat)

        rows = res.data or []

        by_game: dict[str, list[dict[str, Any]]] = {gid: [] for gid in game_ids}
        for row in rows:
            gid = str(row.get("game_id") or "")
            if gid not in by_game:
                continue
            status_val = str(row.get("signup_status") or "confirmed").strip().lower()
            if status_val == "cancelled" or status_val not in ACTIVE_SIGNUP_STATUSES:
                continue

            item_row = dict(row)
            player_obj = item_row.get("players")
            if isinstance(player_obj, dict):
                if player_obj.get("telegram_id") is not None and item_row.get("telegram_id") is None:
                    item_row["telegram_id"] = player_obj.get("telegram_id")
                if player_obj.get("chat_id") is not None and item_row.get("chat_id") is None:
                    item_row["chat_id"] = player_obj.get("chat_id")

            by_game[gid].append(item_row)

        enriched: list[dict[str, Any]] = []
        for game in games:
            gid = str(game.get("id") or "")
            game_chat_id = parse_int_or_none(game.get("chat_id"))
            active_rows = [
                r
                for r in by_game.get(gid, [])
                if game_chat_id is None
                or parse_int_or_none(r.get("chat_id")) is None
                or parse_int_or_none(r.get("chat_id")) == game_chat_id
            ]
            count = len(active_rows)
            item = dict(game)
            item["signups"] = active_rows
            item["signed_up_count"] = count
            item["signups_count"] = count
            enriched.append(item)
        return enriched

    async def _resolve_player_id_by_telegram(
        self,
        telegram_id: int,
        chat_id: int | None,
        user: CurrentUser,
    ) -> str:
        db = get_db()

        def _find_player():
            q = db.table("players").select("id, chat_id").eq("telegram_id", telegram_id)
            if chat_id is not None:
                q = q.eq("chat_id", chat_id)
            return q.limit(1).execute()

        try:
            res = await db_exec(_find_player)
            if res.data and res.data[0].get("id") is not None:
                return str(res.data[0]["id"])
        except Exception:
            if chat_id is None:
                raise

        if chat_id is not None:
            fb_res = await db_exec(
                lambda: db.table("players")
                .select("id")
                .eq("telegram_id", telegram_id)
                .limit(1)
                .execute()
            )
            if fb_res.data and fb_res.data[0].get("id") is not None:
                return str(fb_res.data[0]["id"])

        full_name = (
            str(getattr(user, "full_name", None) or getattr(user, "name", None) or "").strip()
            or (f"@{user.username}" if getattr(user, "username", None) else f"TG #{telegram_id}")
        )
        insert_payload: dict[str, Any] = {
            "telegram_id": telegram_id,
            "name": full_name,
            "gender": "unknown",
        }
        if getattr(user, "username", None):
            insert_payload["telegram_username"] = user.username

        with_chat = dict(insert_payload)
        if chat_id is not None:
            with_chat["chat_id"] = chat_id

        try:
            created = await db_exec(lambda: db.table("players").insert(with_chat).execute())
        except Exception:
            created = await db_exec(lambda: db.table("players").insert(insert_payload).execute())

        if created.data and created.data[0].get("id") is not None:
            return str(created.data[0]["id"])
        raise NotFoundError("Не удалось найти или создать игрока")

    async def get_game(self, game_id: str) -> dict[str, Any]:
        game = await self.repo.get_game(game_id)
        if not game:
            raise NotFoundError("Игра не найдена")
        enriched = await self._enrich_games_with_signups([game])
        return enriched[0]

    async def ensure_game_writable(
        self,
        game_id: str,
        user: CurrentUser,
        allow_closed_edit: bool = False,
    ) -> dict[str, Any]:
        game = await self.get_game(game_id)
        chat_id = parse_int_or_none(game.get("chat_id"))
        ctx = await resolve_access_context(user, chat_id)
        if not ctx.is_stats:
            raise ForbiddenError("Недостаточно прав для изменения игры")

        game_status = str(game.get("status") or "").strip().lower()
        if game_status == "cancelled":
            raise ConflictError("Отменённая игра недоступна для изменения")
        can_edit = bool(allow_closed_edit or game.get("is_editing_closed"))
        if game_status == "closed" and not can_edit:
            raise ConflictError("Игровой день закрыт")
        return game

    async def list_games(self, chat_id: int | None = None) -> list[dict[str, Any]]:
        games = await self.repo.list_games(chat_id=chat_id)
        return await self._enrich_games_with_signups(games)

    async def create_game(self, data: GameCreateSchema, user: CurrentUser) -> dict[str, Any]:
        ctx = await resolve_access_context(user, data.chat_id)
        if not ctx.is_admin:
            raise ForbiddenError("Недостаточно прав для создания игры")

        reminders = _normalize_reminders(getattr(data, "payment_reminders", None))
        payload: dict[str, Any] = {
            "chat_id": data.chat_id,
            "venue_id": data.venue_id,
            "date": data.date.isoformat(),
            "start_time": data.start_time.isoformat(),
            "end_time": data.end_time.isoformat(),
            "entry_fee": data.entry_fee,
            "player_limit": data.player_limit,
            "organizer_name": data.organizer_name.strip(),
            "payment_details": data.payment_details.strip(),
            "status": data.status,
            "publish_at": data.publish_at.isoformat() if data.publish_at else None,
            "payment_reminders": reminders,
        }
        created = await self.repo.create_game(payload)
        enriched = await self._enrich_games_with_signups([created])
        return enriched[0]

    async def update_game(
        self,
        game_id: str,
        data: Any,
        user: CurrentUser,
    ) -> dict[str, Any]:
        existing = await self.get_game(game_id)
        target_chat_id = parse_int_or_none(
            data.get("chat_id") if isinstance(data, dict) else getattr(data, "chat_id", None)
        )
        chat_id = target_chat_id if target_chat_id is not None else parse_int_or_none(existing.get("chat_id"))

        ctx = await resolve_access_context(user, chat_id)
        if not ctx.is_admin:
            raise ForbiddenError("Недостаточно прав для изменения игры")

        raw = data.model_dump(exclude_unset=True) if hasattr(data, "model_dump") else dict(data or {})
        patch: dict[str, Any] = {}

        if "chat_id" in raw and raw["chat_id"] is not None:
            patch["chat_id"] = parse_int_or_none(raw["chat_id"])
        if "venue_id" in raw:
            patch["venue_id"] = raw["venue_id"] or None
        if "date" in raw and raw["date"] is not None:
            patch["date"] = raw["date"].isoformat() if hasattr(raw["date"], "isoformat") else str(raw["date"])
        if "start_time" in raw and raw["start_time"] is not None:
            patch["start_time"] = (
                raw["start_time"].isoformat()
                if hasattr(raw["start_time"], "isoformat")
                else str(raw["start_time"])
            )
        if "end_time" in raw and raw["end_time"] is not None:
            patch["end_time"] = (
                raw["end_time"].isoformat()
                if hasattr(raw["end_time"], "isoformat")
                else str(raw["end_time"])
            )
        if "entry_fee" in raw and raw["entry_fee"] is not None:
            patch["entry_fee"] = raw["entry_fee"]
        if "player_limit" in raw and raw["player_limit"] is not None:
            patch["player_limit"] = raw["player_limit"]
        if "organizer_name" in raw and raw["organizer_name"] is not None:
            patch["organizer_name"] = str(raw["organizer_name"]).strip()
        if "payment_details" in raw and raw["payment_details"] is not None:
            patch["payment_details"] = str(raw["payment_details"]).strip()
        if "status" in raw and raw["status"] is not None:
            patch["status"] = raw["status"]
        if "is_editing_closed" in raw and raw["is_editing_closed"] is not None:
            patch["is_editing_closed"] = bool(raw["is_editing_closed"])
        if "publish_at" in raw:
            pub_at = raw["publish_at"]
            patch["publish_at"] = pub_at.isoformat() if hasattr(pub_at, "isoformat") else pub_at
        if "payment_reminders" in raw:
            patch["payment_reminders"] = _normalize_reminders(raw["payment_reminders"])

        if not patch:
            return existing

        updated = await self.repo.update_game(game_id, patch)
        if not updated:
            raise NotFoundError("Игра не найдена")
        enriched = await self._enrich_games_with_signups([updated])
        return enriched[0]

    async def delete_game(self, game_id: str, user: CurrentUser) -> None:
        existing = await self.get_game(game_id)
        chat_id = parse_int_or_none(existing.get("chat_id"))
        ctx = await resolve_access_context(user, chat_id)
        if not ctx.is_admin:
            raise ForbiddenError("Недостаточно прав для удаления игры")
        deleted = await self.repo.delete_game(game_id)
        if not deleted:
            raise NotFoundError("Игра не найдена")

    async def list_signups(self, game_id: str) -> list[dict[str, Any]]:
        await self.get_game(game_id)
        return await self.repo.list_signups(game_id)

    async def upsert_signup(self, data: SignupCreateSchema, user: CurrentUser) -> dict[str, Any]:
        game = await self.ensure_game_writable(data.game_id, user)
        effective_chat_id = parse_int_or_none(data.chat_id) or parse_int_or_none(game.get("chat_id"))

        player_id = str(data.player_id).strip() if data.player_id else None
        if not player_id and data.telegram_id is not None:
            player_id = await self._resolve_player_id_by_telegram(
                telegram_id=int(data.telegram_id),
                chat_id=effective_chat_id,
                user=user,
            )

        if not player_id:
            raise NotFoundError("Не указан player_id или telegram_id")

        return await self.repo.upsert_signup(
            {
                "game_id": data.game_id,
                "player_id": player_id,
                "signup_status": data.signup_status,
            }
        )


class AnnouncementsService:
    def __init__(
        self,
        repo: AnnouncementsRepo | None = None,
        games_repo: GamesRepo | None = None,
    ) -> None:
        self.repo = repo or AnnouncementsRepo()
        self.games_repo = games_repo or GamesRepo()

    async def get_announcement(self, game_id: str) -> dict[str, Any]:
        game = await self.games_repo.get_game(game_id)
        if not game:
            raise NotFoundError("Игра не найдена")
        ann = await self.repo.get_by_game_id(game_id)
        if not ann:
            raise NotFoundError("Анонс не найден")
        return ann

    async def save_announcement(
        self,
        game_id: str,
        user: CurrentUser,
        target_chat_ids: list[int] | None = None,
        publish_mode: str = "immediate",
        publish_at: datetime | None = None,
        status: str = "draft",
        payment_reminders: list[dict[str, Any]] | None = None,
    ) -> dict[str, Any]:
        game = await self.games_repo.get_game(game_id)
        if not game:
            raise NotFoundError("Игра не найдена")

        chat_id = parse_int_or_none(game.get("chat_id"))
        ctx = await resolve_access_context(user, chat_id)
        if not ctx.is_admin:
            raise ForbiddenError("Недостаточно прав для управления анонсом")

        normalized_chats: list[int] = []
        raw_targets = target_chat_ids if target_chat_ids is not None else ([chat_id] if chat_id is not None else [])
        for raw_cid in raw_targets:
            parsed = parse_int_or_none(raw_cid)
            if parsed is not None and parsed not in normalized_chats:
                normalized_chats.append(parsed)

        reminders = (
            _normalize_reminders(payment_reminders)
            if payment_reminders is not None
            else _normalize_reminders(game.get("payment_reminders"))
        )

        publish_at_iso = publish_at.astimezone(timezone.utc).isoformat() if publish_at else None

        existing = await self.repo.get_by_game_id(game_id)
        saved = await self.repo.upsert(
            {
                "game_id": game_id,
                "chat_id": chat_id,
                "target_chat_ids": normalized_chats,
                "status": status,
                "publish_mode": publish_mode,
                "publish_at": publish_at_iso,
                "published_messages": existing.get("published_messages", []) if existing else [],
                "payment_reminders": reminders,
                "created_by": existing.get("created_by") if existing and existing.get("created_by") is not None else user.id,
            }
        )

        game_patch: dict[str, Any] = {"payment_reminders": reminders}
        if publish_at is not None:
            game_patch["publish_at"] = publish_at_iso
        if status in ("draft", "scheduled", "open", "cancelled"):
            game_patch["status"] = status
        await self.games_repo.update_game(game_id, game_patch)

        return saved

    async def mark_published(self, game_id: str, published_messages: list[dict[str, Any]]) -> dict[str, Any]:
        existing = await self.get_announcement(game_id)
        return await self.repo.upsert(
            {
                **existing,
                "game_id": game_id,
                "status": "published",
                "published_messages": published_messages,
            }
        )