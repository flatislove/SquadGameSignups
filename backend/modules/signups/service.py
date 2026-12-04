from __future__ import annotations

from typing import Any

from backend.core.auth import CurrentUser
from backend.core.permissions import resolve_access_context
from backend.modules.signups.repo import SignupsRepo
from backend.modules.signups.schemas import (
    GameSignupDetailsDTO,
    ParticipantDTO,
    SignupActionResponse,
)

ACTIVE_SIGNUP_STATUSES = {"confirmed", "active", "signed_up"}
CLOSED_GAME_STATUSES = {"closed", "finished", "cancelled", "canceled", "archived"}


class SignupError(Exception):
    def __init__(self, message: str, status_code: int = 400) -> None:
        super().__init__(message)
        self.message = message
        self.status_code = status_code


class SignupsService:
    def __init__(self, repo: SignupsRepo | None = None) -> None:
        self.repo = repo or SignupsRepo()

    @staticmethod
    def _is_active_signup(row: dict[str, Any]) -> bool:
        status = str(row.get("signup_status") or "confirmed").strip().lower()
        return status in ACTIVE_SIGNUP_STATUSES

    @classmethod
    def _build_participants(cls, signup_rows: list[dict[str, Any]]) -> list[ParticipantDTO]:
        participants: list[ParticipantDTO] = []
        for row in signup_rows or []:
            if not cls._is_active_signup(row):
                continue
            pid = row.get("player_id")
            if not pid:
                continue
            player = row.get("players") if isinstance(row.get("players"), dict) else {}
            name = str(player.get("name") or f"Игрок #{pid}").strip()
            raw_username = player.get("telegram_username")
            username = str(raw_username).lstrip("@").strip() if raw_username else None
            participants.append(
                ParticipantDTO(
                    player_id=str(pid),
                    full_name=name,
                    first_name=name,
                    username=username,
                    is_paid=False,
                )
            )
        return participants

    @staticmethod
    def _ensure_game_open(game: dict[str, Any]) -> None:
        status_norm = str(game.get("status") or "").strip().lower()
        if bool(game.get("is_closed")) or status_norm in CLOSED_GAME_STATUSES:
            raise SignupError("Запись на эту игру закрыта", status_code=409)

    async def _resolve_player(
        self,
        user: CurrentUser,
        chat_id: int | None = None,
    ) -> dict[str, Any] | None:
        tg_id = getattr(user, "telegram_id", None)
        if tg_id is None:
            tg_id = getattr(user, "id", None)
        if tg_id is not None:
            try:
                player = await self.repo.get_player_by_telegram_id(
                    telegram_id=int(tg_id),
                    chat_id=chat_id,
                )
                if player:
                    return player
            except (TypeError, ValueError):
                pass

        pid = getattr(user, "player_id", None)
        if pid:
            return {"id": str(pid)}
        return None

    async def _build_details(
        self,
        game: dict[str, Any],
        current_player_id: str | None = None,
    ) -> GameSignupDetailsDTO:
        game_id = str(game.get("id"))
        signup_rows = await self.repo.get_game_signups(game_id)
        participants = self._build_participants(signup_rows)
        is_signed_up = bool(
            current_player_id and any(str(p.player_id) == str(current_player_id) for p in participants)
        )

        venue = game.get("venues") if isinstance(game.get("venues"), dict) else {}
        venue_name = game.get("venue_name") or venue.get("name")
        player_limit = int(game.get("player_limit") or game.get("spots_count") or 0)
        entry_fee = float(game.get("entry_fee") or game.get("price") or 0.0)
        date_val = game.get("date")
        title = str(
            game.get("title") or (f"Игра от {date_val}" if date_val else f"Игра #{game_id}")
        ).strip()

        return GameSignupDetailsDTO(
            id=game_id,
            chat_id=game.get("chat_id"),
            title=title,
            date=str(date_val) if date_val is not None else None,
            start_time=str(game["start_time"]) if game.get("start_time") is not None else None,
            end_time=str(game["end_time"]) if game.get("end_time") is not None else None,
            venue_name=venue_name,
            status=str(game.get("status") or "open"),
            entry_fee=entry_fee,
            player_limit=player_limit,
            signed_up_count=len(participants),
            is_signed_up=is_signed_up,
            is_closed=bool(game.get("is_closed")),
            signups=participants,
        )

    async def get_game_details(
        self,
        game_id: str,
        user: CurrentUser,
        chat_id: int | None = None,
    ) -> GameSignupDetailsDTO:
        game = await self.repo.get_game_with_venue(str(game_id))
        if not game:
            raise SignupError("Игра не найдена", status_code=404)

        effective_chat_id = chat_id if chat_id is not None else game.get("chat_id")
        if chat_id is not None and game.get("chat_id") is not None and int(game["chat_id"]) != int(chat_id):
            raise SignupError("Игра принадлежит другой группе", status_code=404)

        await resolve_access_context(user=user, chat_id=effective_chat_id)

        player = await self._resolve_player(
            user=user,
            chat_id=effective_chat_id,
        )
        current_pid = str(player["id"]) if player and player.get("id") else None
        return await self._build_details(game, current_player_id=current_pid)

    async def signup(
        self,
        game_id: str,
        user: CurrentUser,
        chat_id: int | None = None,
    ) -> SignupActionResponse:
        game = await self.repo.get_game_with_venue(str(game_id))
        if not game:
            raise SignupError("Игра не найдена", status_code=404)
        if chat_id is not None and game.get("chat_id") is not None and int(game["chat_id"]) != int(chat_id):
            raise SignupError("Игра принадлежит другой группе", status_code=404)

        effective_chat_id = chat_id if chat_id is not None else game.get("chat_id")
        await resolve_access_context(user=user, chat_id=effective_chat_id)

        self._ensure_game_open(game)

        player = await self._resolve_player(user=user, chat_id=effective_chat_id)
        if not player or not player.get("id"):
            raise SignupError("Игрок не найден", status_code=404)

        pid = str(player["id"])
        existing = await self.repo.get_signup_record(str(game_id), pid)
        if existing and self._is_active_signup(existing):
            raise SignupError("Вы уже записаны на эту игру", status_code=409)

        current_rows = await self.repo.get_game_signups(str(game_id))
        active_count = len(self._build_participants(current_rows))
        limit = int(game.get("player_limit") or game.get("spots_count") or 0)
        if limit > 0 and active_count >= limit:
            raise SignupError("Свободных мест на игру нет", status_code=409)

        if existing:
            await self.repo.update_signup_status(str(existing["id"]), "confirmed")
        else:
            await self.repo.insert_signup(str(game_id), pid, signup_status="confirmed")

        details = await self._build_details(game, current_player_id=pid)
        balance_val = player.get("balance")
        return SignupActionResponse(
            ok=True,
            action="signup",
            game_id=str(game_id),
            is_signed_up=True,
            signed_up_count=details.signed_up_count,
            player_limit=details.player_limit,
            balance=float(balance_val) if balance_val is not None else None,
            game=details,
        )

    async def cancel_signup(
        self,
        game_id: str,
        user: CurrentUser,
        chat_id: int | None = None,
    ) -> SignupActionResponse:
        game = await self.repo.get_game_with_venue(str(game_id))
        if not game:
            raise SignupError("Игра не найдена", status_code=404)
        if chat_id is not None and game.get("chat_id") is not None and int(game["chat_id"]) != int(chat_id):
            raise SignupError("Игра принадлежит другой группе", status_code=404)

        effective_chat_id = chat_id if chat_id is not None else game.get("chat_id")
        await resolve_access_context(user=user, chat_id=effective_chat_id)

        self._ensure_game_open(game)

        player = await self._resolve_player(user=user, chat_id=effective_chat_id)
        if not player or not player.get("id"):
            raise SignupError("Игрок не найден", status_code=404)

        pid = str(player["id"])
        existing = await self.repo.get_signup_record(str(game_id), pid)
        if not existing or not self._is_active_signup(existing):
            raise SignupError("Вы не записаны на эту игру", status_code=404)

        await self.repo.delete_signup(str(existing["id"]))

        details = await self._build_details(game, current_player_id=pid)
        balance_val = player.get("balance")
        return SignupActionResponse(
            ok=True,
            action="cancel",
            game_id=str(game_id),
            is_signed_up=False,
            signed_up_count=details.signed_up_count,
            player_limit=details.player_limit,
            balance=float(balance_val) if balance_val is not None else None,
            game=details,
        )