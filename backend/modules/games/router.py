from __future__ import annotations

import re
from datetime import datetime
from typing import Any

from fastapi import APIRouter, Body, Depends, Query
from pydantic import BaseModel, Field

from backend.core.auth import CurrentUser, get_current_user
from backend.core.db import db_exec, get_db, parse_int_or_none
from backend.core.errors import AppError, NotFoundError
from backend.modules.games.schemas import GameCreateSchema, SignupCreateSchema
from backend.modules.games.service import AnnouncementsService, GamesService
from backend.modules.matches.schemas import ActionLogCreateSchema, MatchCreateSchema
from backend.modules.matches.service import MatchesService

router = APIRouter(prefix="/api/games", tags=["games"])
service = GamesService()
announcements_service = AnnouncementsService(games_repo=service.repo)
matches_service = MatchesService(games_service=service)


class AnnouncementSaveSchema(BaseModel):
    target_chat_ids: list[int] | None = None
    publish_mode: str = Field(default="immediate")
    publish_at: datetime | None = None
    status: str = Field(default="draft")
    payment_reminders: list[dict[str, Any]] | None = None


def _split_match_title(title: str | None) -> tuple[str, str]:
    raw = (title or "").strip()
    if not raw:
        return "Команда А", "Команда Б"
    parts = re.split(r"\s*(?:—|–|-{1,2}|vs\.?|против)\s*", raw, maxsplit=1, flags=re.IGNORECASE)
    if len(parts) == 2 and parts[0].strip() and parts[1].strip():
        return parts[0].strip(), parts[1].strip()
    return raw, "Соперник"


def _parse_score_pair(score: Any) -> tuple[int, int] | None:
    if score is None:
        return None
    text = str(score).strip()
    if not text:
        return None
    nums = re.findall(r"\d+", text)
    if len(nums) >= 2:
        return int(nums[0]), int(nums[1])
    return None


def _format_match_for_ui(match: dict[str, Any], teams_by_id: dict[str, str]) -> dict[str, Any]:
    team_a_name = teams_by_id.get(str(match.get("team_a_id") or ""), "Команда А")
    team_b_name = teams_by_id.get(str(match.get("team_b_id") or ""), "Команда Б")
    score_a = match.get("team_a_score")
    score_b = match.get("team_b_score")
    score_str = f"{score_a} : {score_b}" if score_a is not None and score_b is not None else ""
    return {
        **match,
        "title": f"{team_a_name} — {team_b_name}",
        "team_a": team_a_name,
        "team_b": team_b_name,
        "score": score_str,
        "status": match.get("match_status") or "active",
    }


def _format_activity_for_ui(row: dict[str, Any], actions_by_id: dict[str, dict[str, Any]], players_by_id: dict[str, str]) -> dict[str, Any]:
    details = row.get("details") if isinstance(row.get("details"), dict) else {}
    action_id = str(row.get("action_id") or "")
    player_id = str(row.get("player_id") or "")
    action_meta = actions_by_id.get(action_id, {})

    title = details.get("title") or action_meta.get("title") or "Активность"
    player_name = details.get("player_name") or players_by_id.get(player_id) or ""
    raw_pts = details.get("points") if details.get("points") is not None else action_meta.get("points", 1)
    try:
        points = float(raw_pts)
    except (TypeError, ValueError):
        points = 1.0

    return {
        "id": str(row.get("id")),
        "game_id": str(row.get("game_id")),
        "match_id": str(row.get("match_id")) if row.get("match_id") else None,
        "action_id": action_id or None,
        "player_id": player_id or None,
        "title": str(title),
        "player_name": str(player_name),
        "points": points,
        "created_at": row.get("created_at"),
        "details": details,
    }


@router.get("")
async def list_games(chat_id: int | None = Query(default=None), _: CurrentUser = Depends(get_current_user)):
    return {"games": await service.list_games(chat_id=chat_id)}


@router.get("/{game_id}")
async def get_game(game_id: str, _: CurrentUser = Depends(get_current_user)):
    try:
        return {"game": await service.get_game(game_id)}
    except AppError as exc:
        raise exc.to_http() from exc


@router.post("")
async def create_game(payload: GameCreateSchema, user: CurrentUser = Depends(get_current_user)):
    try:
        return {"success": True, "game": await service.create_game(payload, user)}
    except AppError as exc:
        raise exc.to_http() from exc


@router.patch("/{game_id}")
async def update_game(
    game_id: str,
    payload: dict[str, Any] = Body(...),
    user: CurrentUser = Depends(get_current_user),
):
    try:
        return {"success": True, "game": await service.update_game(game_id, payload, user)}
    except AppError as exc:
        raise exc.to_http() from exc


@router.delete("/{game_id}")
async def delete_game(game_id: str, user: CurrentUser = Depends(get_current_user)):
    try:
        await service.delete_game(game_id, user)
        return {"success": True}
    except AppError as exc:
        raise exc.to_http() from exc


@router.get("/{game_id}/matches")
async def list_game_matches(game_id: str, _: CurrentUser = Depends(get_current_user)):
    try:
        state = await matches_service.get_state(game_id)
        teams_by_id = {str(t["id"]): str(t.get("name") or "") for t in (state.get("teams") or [])}
        formatted = [_format_match_for_ui(m, teams_by_id) for m in (state.get("matches") or [])]
        return {"matches": formatted}
    except AppError as exc:
        raise exc.to_http() from exc


@router.post("/{game_id}/matches")
async def create_game_match(
    game_id: str,
    payload: dict[str, Any] = Body(default_factory=dict),
    allow_closed_edit: bool = Query(default=False),
    user: CurrentUser = Depends(get_current_user),
):
    try:
        await service.ensure_game_writable(game_id, user, allow_closed_edit=allow_closed_edit)
        team_a_id = payload.get("team_a_id")
        team_b_id = payload.get("team_b_id")
        if not team_a_id or not team_b_id:
            name_a, name_b = _split_match_title(payload.get("title"))
            team_a_id, team_b_id = await matches_service.repo.ensure_match_teams(game_id, name_a, name_b)

        existing = await matches_service.repo.list_matches(game_id)
        next_order = int(payload.get("match_order") or (len(existing) + 1))

        created = await matches_service.create_match(
            MatchCreateSchema(
                game_id=game_id,
                team_a_id=str(team_a_id),
                team_b_id=str(team_b_id),
                match_order=max(1, next_order),
                set_number=max(1, int(payload.get("set_number") or 1)),
                show_score_on_screen=bool(payload.get("show_score_on_screen", True)),
            ),
            user=user,
            allow_closed_edit=allow_closed_edit,
        )

        score_pair = _parse_score_pair(payload.get("score"))
        if score_pair is not None:
            created = await matches_service.update_match(
                str(created["id"]),
                {"team_a_score": score_pair[0], "team_b_score": score_pair[1]},
                user=user,
                allow_closed_edit=allow_closed_edit,
            )

        teams = await matches_service.repo.list_teams(game_id)
        teams_by_id = {str(t["id"]): str(t.get("name") or "") for t in teams}
        formatted = _format_match_for_ui(created, teams_by_id)
        return {"success": True, "match": formatted, **formatted}
    except AppError as exc:
        raise exc.to_http() from exc


@router.patch("/{game_id}/matches/{match_id}")
async def update_game_match(
    game_id: str,
    match_id: str,
    payload: dict[str, Any] = Body(default_factory=dict),
    allow_closed_edit: bool = Query(default=False),
    user: CurrentUser = Depends(get_current_user),
):
    try:
        patch: dict[str, Any] = {}
        if "title" in payload and payload["title"]:
            name_a, name_b = _split_match_title(str(payload["title"]))
            team_a_id, team_b_id = await matches_service.repo.ensure_match_teams(game_id, name_a, name_b)
            patch["team_a_id"] = team_a_id
            patch["team_b_id"] = team_b_id

        if "score" in payload:
            score_pair = _parse_score_pair(payload.get("score"))
            if score_pair is not None:
                patch["team_a_score"] = score_pair[0]
                patch["team_b_score"] = score_pair[1]

        for field in (
            "team_a_id",
            "team_b_id",
            "match_order",
            "set_number",
            "team_a_score",
            "team_b_score",
            "show_score_on_screen",
            "match_status",
        ):
            if field in payload and payload[field] is not None:
                patch[field] = payload[field]

        updated = await matches_service.update_match(
            match_id=match_id,
            data=patch,
            user=user,
            allow_closed_edit=allow_closed_edit,
        )
        teams = await matches_service.repo.list_teams(game_id)
        teams_by_id = {str(t["id"]): str(t.get("name") or "") for t in teams}
        formatted = _format_match_for_ui(updated, teams_by_id)
        return {"success": True, "match": formatted, **formatted}
    except AppError as exc:
        raise exc.to_http() from exc


@router.delete("/{game_id}/matches/{match_id}")
async def delete_game_match(
    game_id: str,
    match_id: str,
    allow_closed_edit: bool = Query(default=False),
    user: CurrentUser = Depends(get_current_user),
):
    try:
        await service.ensure_game_writable(game_id, user, allow_closed_edit=allow_closed_edit)
        await matches_service.delete_match(match_id=match_id, user=user, allow_closed_edit=allow_closed_edit)
        return {"success": True}
    except AppError as exc:
        raise exc.to_http() from exc


@router.get("/{game_id}/matches/{match_id}/activities")
async def list_match_activities(
    game_id: str,
    match_id: str,
    _: CurrentUser = Depends(get_current_user),
):
    try:
        await service.get_game(game_id)
        db = get_db()
        logs_res = await db_exec(
            lambda: db.table("game_action_logs")
            .select("*")
            .eq("game_id", game_id)
            .eq("match_id", match_id)
            .order("created_at")
            .execute()
        )
        actions_res = await db_exec(lambda: db.table("community_actions").select("id, title, points").execute())
        players_res = await db_exec(lambda: db.table("players").select("id, name").execute())

        actions_by_id = {str(a["id"]): a for a in (actions_res.data or []) if a.get("id") is not None}
        players_by_id = {str(p["id"]): str(p.get("name") or "") for p in (players_res.data or []) if p.get("id") is not None}

        activities = [_format_activity_for_ui(r, actions_by_id, players_by_id) for r in (logs_res.data or [])]
        return {"activities": activities}
    except AppError as exc:
        raise exc.to_http() from exc


@router.post("/{game_id}/matches/{match_id}/activities")
async def create_match_activity(
    game_id: str,
    match_id: str,
    payload: dict[str, Any] = Body(default_factory=dict),
    allow_closed_edit: bool = Query(default=False),
    user: CurrentUser = Depends(get_current_user),
):
    try:
        game = await service.ensure_game_writable(game_id, user, allow_closed_edit=allow_closed_edit)
        chat_id = parse_int_or_none(game.get("chat_id"))

        title = str(payload.get("title") or "Активность").strip() or "Активность"
        player_name = str(payload.get("player_name") or payload.get("playerName") or "").strip()
        try:
            points = float(payload.get("points") if payload.get("points") is not None else 1)
        except (TypeError, ValueError):
            points = 1.0

        action_id = payload.get("action_id") or await matches_service.repo.ensure_community_action(
            chat_id=chat_id,
            title=title,
            points=points,
        )
        player_id = payload.get("player_id") or await matches_service.repo.resolve_player_id(
            chat_id=chat_id,
            player_name=player_name,
        )

        details = {
            **(payload.get("details") if isinstance(payload.get("details"), dict) else {}),
            "title": title,
            "player_name": player_name,
            "points": points,
        }

        created = await matches_service.log_action(
            ActionLogCreateSchema(
                game_id=game_id,
                match_id=match_id,
                action_id=str(action_id),
                player_id=str(player_id) if player_id else None,
                details=details,
            ),
            user=user,
            allow_closed_edit=allow_closed_edit,
        )
        formatted = _format_activity_for_ui(created, {str(action_id): {"title": title, "points": points}}, {})
        return {"success": True, "activity": formatted, **formatted}
    except AppError as exc:
        raise exc.to_http() from exc


@router.patch("/{game_id}/matches/{match_id}/activities/{activity_id}")
async def update_match_activity(
    game_id: str,
    match_id: str,
    activity_id: str,
    payload: dict[str, Any] = Body(default_factory=dict),
    allow_closed_edit: bool = Query(default=False),
    user: CurrentUser = Depends(get_current_user),
):
    try:
        existing = await matches_service.repo.get_action_log(activity_id)
        if not existing or str(existing.get("game_id")) != str(game_id):
            raise NotFoundError("Запись активности не найдена")

        game = await service.ensure_game_writable(game_id, user, allow_closed_edit=allow_closed_edit)
        chat_id = parse_int_or_none(game.get("chat_id"))

        prev_details = existing.get("details") if isinstance(existing.get("details"), dict) else {}
        title = str(payload.get("title") if "title" in payload else prev_details.get("title") or "Активность").strip()
        player_name = str(
            payload.get("player_name")
            if "player_name" in payload
            else payload.get("playerName")
            if "playerName" in payload
            else prev_details.get("player_name")
            or ""
        ).strip()

        raw_pts = payload.get("points") if "points" in payload else prev_details.get("points", 1)
        try:
            points = float(raw_pts)
        except (TypeError, ValueError):
            points = 1.0

        action_id = payload.get("action_id") or await matches_service.repo.ensure_community_action(
            chat_id=chat_id,
            title=title or "Активность",
            points=points,
        )
        player_id = (
            payload.get("player_id")
            if "player_id" in payload
            else await matches_service.repo.resolve_player_id(chat_id=chat_id, player_name=player_name)
        )

        next_details = {
            **prev_details,
            "title": title or "Активность",
            "player_name": player_name,
            "points": points,
        }

        updated = await matches_service.update_action_log(
            log_id=activity_id,
            data={
                "match_id": match_id,
                "action_id": str(action_id),
                "player_id": str(player_id) if player_id else None,
                "details": next_details,
            },
            user=user,
            allow_closed_edit=allow_closed_edit,
        )
        formatted = _format_activity_for_ui(updated, {str(action_id): {"title": title, "points": points}}, {})
        return {"success": True, "activity": formatted, **formatted}
    except AppError as exc:
        raise exc.to_http() from exc


@router.delete("/{game_id}/matches/{match_id}/activities/{activity_id}")
async def delete_match_activity(
    game_id: str,
    match_id: str,
    activity_id: str,
    allow_closed_edit: bool = Query(default=False),
    user: CurrentUser = Depends(get_current_user),
):
    try:
        existing = await matches_service.repo.get_action_log(activity_id)
        if not existing or str(existing.get("game_id")) != str(game_id):
            raise NotFoundError("Запись активности не найдена")
        await matches_service.delete_action_log(log_id=activity_id, user=user, allow_closed_edit=allow_closed_edit)
        return {"success": True}
    except AppError as exc:
        raise exc.to_http() from exc


@router.get("/{game_id}/announcement")
async def get_announcement(game_id: str, _: CurrentUser = Depends(get_current_user)):
    try:
        return {"announcement": await announcements_service.get_announcement(game_id)}
    except AppError as exc:
        raise exc.to_http() from exc


@router.post("/{game_id}/announcement")
async def save_announcement(
    game_id: str,
    payload: AnnouncementSaveSchema,
    user: CurrentUser = Depends(get_current_user),
):
    try:
        announcement = await announcements_service.save_announcement(
            game_id=game_id,
            user=user,
            target_chat_ids=payload.target_chat_ids,
            publish_mode=payload.publish_mode,
            publish_at=payload.publish_at,
            status=payload.status,
            payment_reminders=payload.payment_reminders,
        )
        return {"success": True, "announcement": announcement}
    except AppError as exc:
        raise exc.to_http() from exc


@router.get("/{game_id}/signups")
async def list_signups(
    game_id: str,
    chat_id: int | None = Query(default=None),
    _: CurrentUser = Depends(get_current_user),
):
    try:
        signups = await service.list_signups(game_id)
        target_chat_id = parse_int_or_none(chat_id)
        if target_chat_id is not None:
            filtered: list[dict[str, Any]] = []
            for row in signups:
                player_obj = row.get("players") if isinstance(row.get("players"), dict) else {}
                row_chat_id = parse_int_or_none(row.get("chat_id") or player_obj.get("chat_id"))
                if row_chat_id is None or row_chat_id == target_chat_id:
                    filtered.append(row)
            signups = filtered
        return {"signups": signups}
    except AppError as exc:
        raise exc.to_http() from exc


@router.post("/signups")
async def upsert_signup(payload: SignupCreateSchema, user: CurrentUser = Depends(get_current_user)):
    try:
        resolved_tg_id = parse_int_or_none(
            payload.telegram_id
            if payload.telegram_id is not None
            else (
                getattr(user, "telegram_id", None)
                or getattr(user, "tg_id", None)
                or getattr(user, "id", None)
            )
        )
        resolved_chat_id = parse_int_or_none(payload.chat_id)
        if resolved_chat_id is None:
            game = await service.get_game(payload.game_id)
            resolved_chat_id = parse_int_or_none(game.get("chat_id"))

        enriched_payload = payload.model_copy(
            update={
                "telegram_id": resolved_tg_id,
                "chat_id": resolved_chat_id,
            }
        )
        return {"success": True, "signup": await service.upsert_signup(enriched_payload, user)}
    except AppError as exc:
        raise exc.to_http() from exc