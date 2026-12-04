from __future__ import annotations

from datetime import datetime, timezone
from typing import Any

from backend.core.auth import CurrentUser
from backend.core.db import parse_int_or_none
from backend.core.errors import NotFoundError, ValidationError
from backend.modules.games.service import GamesService
from backend.modules.matches.repo import MatchesRepo
from backend.modules.matches.schemas import (
    ActionLogCreateSchema,
    ActionLogUpdateSchema,
    LineupAssignSchema,
    MatchCreateSchema,
    MatchScoreUpdateSchema,
    MatchUpdateSchema,
    SubstitutionCreateSchema,
    TeamCreateSchema,
)


def resolve_credit_player(outgoing_id: str, incoming_id: str, played_full_set: bool) -> str:
    return incoming_id if played_full_set else outgoing_id


class MatchesService:
    def __init__(self, repo: MatchesRepo | None = None, games_service: GamesService | None = None) -> None:
        self.repo = repo or MatchesRepo()
        self.games_service = games_service or GamesService()

    async def get_state(self, game_id: str) -> dict[str, Any]:
        game = await self.games_service.get_game(game_id)
        teams = await self.repo.list_teams(game_id)
        lineups = await self.repo.list_lineups(game_id)
        matches = await self.repo.list_matches(game_id)
        return {"game": game, "teams": teams, "lineups": lineups, "matches": matches}

    async def create_team(
        self, data: TeamCreateSchema, user: CurrentUser, allow_closed_edit: bool = False
    ) -> dict[str, Any]:
        await self.games_service.ensure_game_writable(data.game_id, user, allow_closed_edit=allow_closed_edit)
        return await self.repo.create_team({"game_id": data.game_id, "name": data.name.strip()})

    async def assign_lineup(
        self, data: LineupAssignSchema, user: CurrentUser, allow_closed_edit: bool = False
    ) -> dict[str, Any] | None:
        await self.games_service.ensure_game_writable(data.game_id, user, allow_closed_edit=allow_closed_edit)
        return await self.repo.set_lineup(data.game_id, data.player_id, data.team_id)

    async def create_match(
        self, data: MatchCreateSchema, user: CurrentUser, allow_closed_edit: bool = False
    ) -> dict[str, Any]:
        await self.games_service.ensure_game_writable(data.game_id, user, allow_closed_edit=allow_closed_edit)
        if data.team_a_id == data.team_b_id:
            raise ValidationError("Команды матча должны различаться")
        return await self.repo.create_match(
            {
                "game_id": data.game_id,
                "team_a_id": data.team_a_id,
                "team_b_id": data.team_b_id,
                "match_order": data.match_order,
                "set_number": data.set_number,
                "team_a_score": 0,
                "team_b_score": 0,
                "show_score_on_screen": data.show_score_on_screen,
                "match_status": "scheduled",
            }
        )

    async def update_match(
        self,
        match_id: str,
        data: MatchUpdateSchema | dict[str, Any],
        user: CurrentUser,
        allow_closed_edit: bool = False,
    ) -> dict[str, Any]:
        match = await self.repo.get_match(match_id)
        if not match:
            raise NotFoundError("Матч не найден")
        await self.games_service.ensure_game_writable(
            str(match["game_id"]), user, allow_closed_edit=allow_closed_edit
        )

        payload = data.model_dump(exclude_unset=True) if isinstance(data, MatchUpdateSchema) else dict(data or {})
        team_a_id = payload.get("team_a_id", match.get("team_a_id"))
        team_b_id = payload.get("team_b_id", match.get("team_b_id"))
        if team_a_id and team_b_id and team_a_id == team_b_id:
            raise ValidationError("Команды матча должны различаться")

        patch: dict[str, Any] = {}
        for field in (
            "team_a_id",
            "team_b_id",
            "match_order",
            "set_number",
            "team_a_score",
            "team_b_score",
            "show_score_on_screen",
        ):
            if field in payload and payload[field] is not None:
                patch[field] = max(0, int(payload[field])) if field.endswith("_score") else payload[field]

        if "match_status" in payload and payload["match_status"] is not None:
            status_val = payload["match_status"]
            patch["match_status"] = status_val
            if status_val == "finished" and not match.get("finished_at"):
                patch["finished_at"] = datetime.now(timezone.utc).isoformat()
            elif status_val != "finished":
                patch["finished_at"] = None

        if not patch:
            return match

        updated = await self.repo.update_match(match_id, patch)
        return updated or {**match, **patch}

    async def delete_match(
        self,
        match_id: str,
        user: CurrentUser,
        allow_closed_edit: bool = False,
    ) -> None:
        match = await self.repo.get_match(match_id)
        if not match:
            raise NotFoundError("Матч не найден")
        await self.games_service.ensure_game_writable(
            str(match["game_id"]), user, allow_closed_edit=allow_closed_edit
        )
        deleted = await self.repo.delete_match(match_id)
        if not deleted:
            raise NotFoundError("Матч не найден")

    async def update_score(
        self, match_id: str, data: MatchScoreUpdateSchema, user: CurrentUser, allow_closed_edit: bool = False
    ) -> dict[str, Any]:
        match = await self.repo.get_match(match_id)
        if not match:
            raise NotFoundError("Матч не найден")
        await self.games_service.ensure_game_writable(str(match["game_id"]), user, allow_closed_edit=allow_closed_edit)

        patch: dict[str, Any] = {
            "team_a_score": max(0, data.team_a_score),
            "team_b_score": max(0, data.team_b_score),
        }
        if data.show_score_on_screen is not None:
            patch["show_score_on_screen"] = data.show_score_on_screen
        if data.match_status is not None:
            patch["match_status"] = data.match_status
            if data.match_status == "finished" and not match.get("finished_at"):
                patch["finished_at"] = datetime.now(timezone.utc).isoformat()
            elif data.match_status != "finished":
                patch["finished_at"] = None

        updated = await self.repo.update_match(match_id, patch)
        return updated or {**match, **patch}

    async def create_substitution(
        self, data: SubstitutionCreateSchema, user: CurrentUser, allow_closed_edit: bool = False
    ) -> dict[str, Any]:
        await self.games_service.ensure_game_writable(data.game_id, user, allow_closed_edit=allow_closed_edit)
        if data.outgoing_player_id == data.incoming_player_id:
            raise ValidationError("Игроки замены должны различаться")
        credit_id = data.credit_player_id or resolve_credit_player(
            data.outgoing_player_id, data.incoming_player_id, data.played_full_set
        )
        return await self.repo.create_substitution(
            {
                "game_id": data.game_id,
                "match_id": data.match_id,
                "team_id": data.team_id,
                "set_number": data.set_number,
                "outgoing_player_id": data.outgoing_player_id,
                "incoming_player_id": data.incoming_player_id,
                "played_full_set": data.played_full_set,
                "credit_player_id": credit_id,
            }
        )

    async def log_action(
        self, data: ActionLogCreateSchema, user: CurrentUser, allow_closed_edit: bool = False
    ) -> dict[str, Any]:
        game = await self.games_service.ensure_game_writable(data.game_id, user, allow_closed_edit=allow_closed_edit)
        return await self.repo.create_action_log(
            {
                "chat_id": parse_int_or_none(game.get("chat_id")),
                "game_id": data.game_id,
                "match_id": data.match_id,
                "action_id": data.action_id,
                "player_id": data.player_id,
                "details": data.details or {},
            }
        )

    async def update_action_log(
        self,
        log_id: str,
        data: ActionLogUpdateSchema | dict[str, Any],
        user: CurrentUser,
        allow_closed_edit: bool = False,
    ) -> dict[str, Any]:
        existing = await self.repo.get_action_log(log_id)
        if not existing:
            raise NotFoundError("Запись активности не найдена")
        await self.games_service.ensure_game_writable(
            str(existing["game_id"]), user, allow_closed_edit=allow_closed_edit
        )

        payload = (
            data.model_dump(exclude_unset=True) if isinstance(data, ActionLogUpdateSchema) else dict(data or {})
        )
        patch: dict[str, Any] = {}
        for field in ("match_id", "action_id", "player_id", "details"):
            if field in payload and payload[field] is not None:
                patch[field] = payload[field]

        if not patch:
            return existing

        updated = await self.repo.update_action_log(log_id, patch)
        return updated or {**existing, **patch}

    async def delete_action_log(
        self,
        log_id: str,
        user: CurrentUser,
        allow_closed_edit: bool = False,
    ) -> None:
        existing = await self.repo.get_action_log(log_id)
        if not existing:
            raise NotFoundError("Запись активности не найдена")
        await self.games_service.ensure_game_writable(
            str(existing["game_id"]), user, allow_closed_edit=allow_closed_edit
        )
        await self.repo.delete_action_log(log_id)

    async def undo_last_action(
        self, game_id: str, match_id: str | None, user: CurrentUser, allow_closed_edit: bool = False
    ) -> dict[str, Any]:
        await self.games_service.ensure_game_writable(game_id, user, allow_closed_edit=allow_closed_edit)
        last_log = await self.repo.get_last_action_log(game_id=game_id, match_id=match_id)
        if not last_log:
            raise NotFoundError("Нет действий для отмены")
        await self.repo.delete_action_log(str(last_log["id"]))
        return {"undone_action": last_log}