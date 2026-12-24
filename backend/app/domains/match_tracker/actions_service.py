from __future__ import annotations

import json
import logging
from typing import Any, Awaitable, Callable
from uuid import UUID

from sqlalchemy.exc import IntegrityError
from sqlalchemy.ext.asyncio import AsyncSession

from backend.app.core.errors import BadRequestError, ConflictError, NotFoundError
from backend.app.core.time import utc_now
from backend.app.domains.match_tracker.repository import MatchTrackerRepository
from backend.app.domains.match_tracker.schemas import (
    ActionLogItem,
    CreateSubstitutionRequest,
    GameMatchItem,
    RecordActionRequest,
    SubstitutionItem,
    UpsertMatchResultRequest,
)
from backend.app.domains.match_tracker.scoreboard_sync import (
    sync_scoreboard_for_match_result,
    sync_scoreboard_score,
)

logger = logging.getLogger(__name__)


def normalize_details(raw_details: Any) -> dict[str, Any]:
    if isinstance(raw_details, dict):
        return dict(raw_details)
    if isinstance(raw_details, str) and raw_details.strip():
        try:
            parsed = json.loads(raw_details)
            return dict(parsed) if isinstance(parsed, dict) else {}
        except (TypeError, ValueError):
            return {}
    return {}


async def _get_match_row(
    repo: MatchTrackerRepository,
    game_id: UUID,
    match_id: UUID,
) -> dict[str, Any] | None:
    get_match_fn = getattr(repo, "get_game_match", None)
    if callable(get_match_fn):
        row = await get_match_fn(game_id, match_id)
        return dict(row) if row is not None else None
    return None


async def upsert_match_result(
    session: AsyncSession,
    repo: MatchTrackerRepository,
    *,
    tg_user_id: int,
    game_id: UUID,
    community_id: UUID,
    payload: UpsertMatchResultRequest,
) -> GameMatchItem:
    if payload.team_a_id == payload.team_b_id:
        raise BadRequestError("Teams must be different")

    finished_at = utc_now() if payload.match_status == "finished" else None

    try:
        async with session.begin_nested():
            if payload.match_id is not None:
                row = await repo.update_game_match(
                    game_id=game_id,
                    match_id=payload.match_id,
                    team_a_id=payload.team_a_id,
                    team_b_id=payload.team_b_id,
                    match_order=payload.match_order,
                    team_a_score=payload.team_a_score,
                    team_b_score=payload.team_b_score,
                    match_status=payload.match_status,
                    finished_at=finished_at,
                )
                if not row:
                    raise NotFoundError("Match not found")
            else:
                row = await repo.insert_game_match(
                    game_id=game_id,
                    team_a_id=payload.team_a_id,
                    team_b_id=payload.team_b_id,
                    match_order=payload.match_order,
                    team_a_score=payload.team_a_score,
                    team_b_score=payload.team_b_score,
                    match_status=payload.match_status,
                    finished_at=finished_at,
                )

        await session.commit()
    except IntegrityError as exc:
        await session.rollback()
        logger.warning(
            "IntegrityError upserting match result for game_id=%s by tg_user_id=%s",
            game_id,
            tg_user_id,
            exc_info=True,
        )
        raise ConflictError("Invalid match reference or conflicting match state") from exc

    await sync_scoreboard_for_match_result(
        session,
        game_id=game_id,
        community_id=community_id,
        match_row=row,
        match_status=payload.match_status,
    )
    return GameMatchItem(**row)


async def create_substitution(
    session: AsyncSession,
    repo: MatchTrackerRepository,
    *,
    tg_user_id: int,
    game_id: UUID,
    payload: CreateSubstitutionRequest,
    resolve_live_match_id: Callable[[UUID, int, UUID], Awaitable[UUID]],
) -> SubstitutionItem:
    if payload.outgoing_player_id == payload.incoming_player_id:
        raise BadRequestError("Outgoing and incoming players must differ")

    credit_id = payload.credit_player_id or payload.outgoing_player_id
    if credit_id not in (payload.outgoing_player_id, payload.incoming_player_id):
        raise BadRequestError("credit_player_id must match outgoing or incoming player")

    try:
        async with session.begin_nested():
            match_id = payload.match_id
            if match_id is None:
                match_id = await resolve_live_match_id(game_id, payload.match_order, payload.team_id)

            row = await repo.insert_substitution(
                game_id=game_id,
                match_id=match_id,
                team_id=payload.team_id,
                outgoing_player_id=payload.outgoing_player_id,
                incoming_player_id=payload.incoming_player_id,
                played_full_set=payload.played_full_set,
                credit_player_id=credit_id,
            )

        await session.commit()
    except IntegrityError as exc:
        await session.rollback()
        logger.warning(
            "IntegrityError creating substitution for game_id=%s by tg_user_id=%s",
            game_id,
            tg_user_id,
            exc_info=True,
        )
        raise BadRequestError("Invalid match, team, or player reference for substitution") from exc

    return SubstitutionItem(**row)


async def record_action(
    session: AsyncSession,
    repo: MatchTrackerRepository,
    *,
    tg_user_id: int,
    game_id: UUID,
    community_id: UUID,
    payload: RecordActionRequest,
) -> ActionLogItem:
    action_row = await repo.get_community_action(payload.action_id, community_id)
    if not action_row:
        raise NotFoundError("Action not found in game community")

    match_row: dict[str, Any] | None = None
    if payload.match_id is not None and payload.increment_score_team_id is not None:
        match_row = await _get_match_row(repo, game_id, payload.match_id)

    updated_match: dict[str, Any] | None = None
    try:
        async with session.begin_nested():
            if payload.match_id is not None and payload.increment_score_team_id is not None:
                res = await repo.increment_match_score_for_team(
                    game_id=game_id,
                    match_id=payload.match_id,
                    team_id=payload.increment_score_team_id,
                )
                if isinstance(res, dict):
                    updated_match = res

            log_row = await repo.insert_action_log(
                game_id=game_id,
                match_id=payload.match_id,
                action_id=payload.action_id,
                player_id=payload.player_id,
                details=payload.details,
            )

        player_name: str | None = None
        if payload.player_id is not None:
            player_name = await repo.get_player_name(payload.player_id)

        await session.commit()
    except IntegrityError as exc:
        await session.rollback()
        logger.warning(
            "IntegrityError recording action for game_id=%s by tg_user_id=%s",
            game_id,
            tg_user_id,
            exc_info=True,
        )
        raise BadRequestError("Invalid match or player reference for action log") from exc

    if payload.match_id is not None and payload.increment_score_team_id is not None:
        target_team_id = str(payload.increment_score_team_id)
        ref_match = updated_match or match_row
        if ref_match is not None:
            is_left = target_team_id == str(ref_match.get("team_a_id"))
            is_right = target_team_id == str(ref_match.get("team_b_id"))
            if is_left or is_right:
                if updated_match is not None:
                    await sync_scoreboard_score(
                        session,
                        game_id=game_id,
                        community_id=community_id,
                        left=int(updated_match["team_a_score"]),
                        right=int(updated_match["team_b_score"]),
                    )
                else:
                    await sync_scoreboard_score(
                        session,
                        game_id=game_id,
                        community_id=community_id,
                        left_delta=1 if is_left else 0,
                        right_delta=1 if is_right else 0,
                    )

    return ActionLogItem(
        id=log_row["id"],
        game_id=log_row["game_id"],
        match_id=log_row["match_id"],
        action_id=log_row["action_id"],
        action_title=action_row["title"],
        points=float(action_row["points"]),
        player_id=log_row["player_id"],
        player_name=player_name,
        details=normalize_details(log_row.get("details")),
        created_at=log_row["created_at"],
    )


async def undo_last_match_action(
    session: AsyncSession,
    repo: MatchTrackerRepository,
    *,
    tg_user_id: int,
    game_id: UUID,
    community_id: UUID,
    match_id: UUID | None = None,
) -> ActionLogItem:
    try:
        async with session.begin_nested():
            deleted_row = await repo.delete_latest_action_log_for_match(game_id, match_id)
            if not deleted_row:
                raise NotFoundError("No action log entry to undo")

            target_match_id = deleted_row.get("match_id") or match_id
            details = normalize_details(deleted_row.get("details"))
            team_id_raw = details.get("team_id")
            decrement_fn = getattr(repo, "decrement_match_score_for_team", None)
            if target_match_id is not None and team_id_raw and callable(decrement_fn):
                try:
                    await decrement_fn(game_id, UUID(str(target_match_id)), UUID(str(team_id_raw)))
                except (TypeError, ValueError):
                    pass

        action_row = await repo.get_community_action(deleted_row["action_id"], community_id)
        player_name: str | None = None
        if deleted_row["player_id"] is not None:
            player_name = await repo.get_player_name(deleted_row["player_id"])

        await session.commit()
    except IntegrityError as exc:
        await session.rollback()
        logger.warning(
            "IntegrityError undoing last action for game_id=%s by tg_user_id=%s",
            game_id,
            tg_user_id,
            exc_info=True,
        )
        raise ConflictError("Could not undo action due to conflicting state") from exc

    target_match_id = deleted_row.get("match_id") or match_id
    if target_match_id is not None:
        match_row = await _get_match_row(repo, game_id, UUID(str(target_match_id)))
        if match_row is not None:
            await sync_scoreboard_score(
                session,
                game_id=game_id,
                community_id=community_id,
                left=int(match_row["team_a_score"]),
                right=int(match_row["team_b_score"]),
            )

    return ActionLogItem(
        id=deleted_row["id"],
        game_id=deleted_row["game_id"],
        match_id=deleted_row["match_id"],
        action_id=deleted_row["action_id"],
        action_title=action_row["title"] if action_row else "",
        points=float(action_row["points"]) if action_row else 0.0,
        player_id=deleted_row["player_id"],
        player_name=player_name,
        details=normalize_details(deleted_row.get("details")),
        created_at=deleted_row["created_at"],
    )


async def undo_action(
    session: AsyncSession,
    repo: MatchTrackerRepository,
    *,
    game_id: UUID,
    action_log_id: UUID,
    community_id: UUID | None = None,
) -> None:
    deleted_match_id: Any = None
    try:
        async with session.begin_nested():
            get_log_fn = getattr(repo, "get_action_log", None)
            if callable(get_log_fn):
                existing = await get_log_fn(game_id, action_log_id)
                if isinstance(existing, dict):
                    deleted_match_id = existing.get("match_id")

            deleted = await repo.delete_action_log(game_id, action_log_id)
            if not deleted:
                raise NotFoundError("Action log entry not found")
        await session.commit()
    except IntegrityError as exc:
        await session.rollback()
        logger.warning(
            "IntegrityError deleting action_log_id=%s in game_id=%s",
            action_log_id,
            game_id,
            exc_info=True,
        )
        raise ConflictError("Could not delete action log entry") from exc

    if deleted_match_id is not None:
        match_row = await _get_match_row(repo, game_id, UUID(str(deleted_match_id)))
        if match_row is not None:
            await sync_scoreboard_score(
                session,
                game_id=game_id,
                community_id=community_id,
                left=int(match_row["team_a_score"]),
                right=int(match_row["team_b_score"]),
            )
