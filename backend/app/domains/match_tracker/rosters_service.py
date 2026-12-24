from __future__ import annotations

from itertools import combinations
import logging
import random
from typing import Any
from uuid import UUID

from sqlalchemy.exc import IntegrityError
from sqlalchemy.ext.asyncio import AsyncSession

from backend.app.core.errors import BadRequestError, ConflictError
from backend.app.domains.match_tracker.repository import MatchTrackerRepository
from backend.app.domains.match_tracker.schemas import GameTeamItem, UpdateRostersRequest

logger = logging.getLogger(__name__)


async def update_rosters(
    session: AsyncSession,
    repo: MatchTrackerRepository,
    tg_user_id: int,
    game_id: UUID,
    payload: UpdateRostersRequest,
) -> list[GameTeamItem]:
    seen_players: set[UUID] = set()
    seen_names: set[str] = set()
    result_teams: list[GameTeamItem] = []

    try:
        async with session.begin_nested():
            for t_in in payload.teams:
                clean_name = t_in.name.strip()
                if not clean_name:
                    raise BadRequestError("Team name must not be empty")
                if clean_name in seen_names:
                    raise BadRequestError(f"Duplicate team name '{clean_name}' in game")
                seen_names.add(clean_name)

                if t_in.id is not None:
                    row = await repo.update_game_team_name(game_id, t_in.id, clean_name)
                    if not row:
                        row = await repo.upsert_game_team_by_name(game_id, clean_name)
                    team_id: UUID = row["id"]
                else:
                    row = await repo.upsert_game_team_by_name(game_id, clean_name)
                    team_id = row["id"]

                await repo.delete_team_lineups(game_id, team_id)

                assigned_for_team: list[UUID] = []
                for pid in t_in.player_ids:
                    if pid in seen_players:
                        continue
                    seen_players.add(pid)
                    assigned_for_team.append(pid)
                    await repo.upsert_game_lineup(game_id, team_id, pid)

                result_teams.append(
                    GameTeamItem(
                        id=team_id,
                        game_id=game_id,
                        name=clean_name,
                        player_ids=assigned_for_team,
                    )
                )

        await session.commit()
    except IntegrityError as exc:
        await session.rollback()
        logger.warning(
            "IntegrityError updating rosters for game_id=%s by tg_user_id=%s",
            game_id,
            tg_user_id,
            exc_info=True,
        )
        raise ConflictError("Team name or lineup assignment conflicts with game rules") from exc

    return result_teams


async def balance_lineups(
    repo: MatchTrackerRepository,
    game_id: UUID,
    *,
    team_count: int = 3,
    max_variants: int = 5,
) -> dict[str, Any]:
    """Generate up to max_variants (default 5) balanced lineups using TrueSkill."""
    num_teams = max(2, int(team_count))
    limit_variants = max(1, min(5, int(max_variants)))

    signups_rows = await repo.list_game_signups(game_id)
    if len(signups_rows) < num_teams:
        return {"variants": [], "message": "Недостаточно игроков для балансировки"}

    entries: list[tuple[str, float, float]] = []
    for idx, row in enumerate(signups_rows):
        pid_raw = row.get("player_id") or row.get("user_id") or row.get("id") or idx
        mu_val = float(row.get("mu", 25.0) or 25.0)
        sigma_val = float(row.get("sigma", 8.333) or 8.333)
        entries.append((str(pid_raw), mu_val, sigma_val))

    sorted_entries = sorted(entries, key=lambda item: item[1] - 3.0 * item[2], reverse=True)
    variants: list[dict[str, Any]] = []
    seen_splits: set[tuple[tuple[str, ...], ...]] = set()

    for attempt in range(limit_variants * 4):
        if len(variants) >= limit_variants:
            break

        shuffled = sorted_entries.copy()
        if attempt > 0:
            random.shuffle(shuffled)

        n = len(shuffled)
        base_sizes = [n // num_teams + (1 if i < n % num_teams else 0) for i in range(num_teams)]

        if num_teams == 3 and n <= 12:
            indices = list(range(n))
            best_split: tuple[list[tuple[str, float, float]], ...] | None = None
            best_score: tuple[float, float] | None = None

            for c0 in combinations(indices, base_sizes[0]):
                s0 = set(c0)
                rem1 = [i for i in indices if i not in s0]
                for c1 in combinations(rem1, base_sizes[1]):
                    s1 = set(c1)
                    c2 = [i for i in rem1 if i not in s1]

                    t0 = [shuffled[i] for i in c0]
                    t1 = [shuffled[i] for i in c1]
                    t2 = [shuffled[i] for i in c2]

                    str0 = sum(p[1] for p in t0) / len(t0) if t0 else 0.0
                    str1 = sum(p[1] for p in t1) / len(t1) if t1 else 0.0
                    str2 = sum(p[1] for p in t2) / len(t2) if t2 else 0.0

                    spread = max(str0, str1, str2) - min(str0, str1, str2)
                    sigma_imb = (
                        abs(sum(p[2] for p in t0) - sum(p[2] for p in t1))
                        + abs(sum(p[2] for p in t1) - sum(p[2] for p in t2))
                    )
                    score = (spread, sigma_imb)
                    if best_score is None or score < best_score:
                        best_score = score
                        best_split = (t0, t1, t2)

            buckets = list(best_split) if best_split is not None else [[] for _ in range(num_teams)]
        else:
            buckets = [[] for _ in range(num_teams)]
            for idx, item in enumerate(shuffled):
                cycle = idx // num_teams
                pos = idx % num_teams
                bucket_idx = pos if cycle % 2 == 0 else (num_teams - 1 - pos)
                buckets[bucket_idx].append(item)

        team_ids = [[item[0] for item in group] for group in buckets]
        split_key = tuple(tuple(sorted(group)) for group in team_ids)
        if split_key in seen_splits:
            continue
        seen_splits.add(split_key)

        ratings = [
            round(sum(item[1] for item in group) / len(group), 4) if group else 0.0
            for group in buckets
        ]
        spread = round(max(ratings) - min(ratings), 4) if ratings else 0.0

        variants.append(
            {
                "teams": team_ids,
                "team_ratings": ratings,
                "rating_spread": spread,
            }
        )

    return {
        "variants": variants,
        "message": f"Сгенерировано {len(variants)} вариантов баланса",
    }
