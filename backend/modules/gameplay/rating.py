from __future__ import annotations

import asyncio
from datetime import datetime, timezone
import logging
import math
from typing import Any

from fastapi import APIRouter, Depends, HTTPException, Query, status
from pydantic import BaseModel

from backend.modules.gameplay.common import (
    ACTIVE_MATCH_SUBSTITUTIONS,
    DEFAULT_ACTION_POINTS,
    _db,
    _ensure_game_writable,
    _game_chat_id,
    _resolve_set_credit_player,
)
from backend.core.auth import get_current_user
from backend.core.db import get_db
from backend.core.permissions import resolve_access_context

router = APIRouter(tags=["match-rating"])
logger = logging.getLogger(__name__)

DEFAULT_MU = 25.0
DEFAULT_SIGMA = 8.333333333333334
BETA = 4.166666666666667
DYNAMICS_FACTOR = 0.08333333333333333


class RecalculateGameRatingSchema(BaseModel):
    force: bool = False


async def _require_rating_stats_access(game_id: str, user: dict[str, Any]) -> None:
    raw_user_id = user.get("id")
    if raw_user_id is None:
        raise HTTPException(status_code=status.HTTP_401_UNAUTHORIZED, detail="Unauthorized")
    ctx = await resolve_access_context(user_id=int(raw_user_id), game_id=str(game_id))
    if not ctx.is_stats:
        raise HTTPException(
            status_code=status.HTTP_403_FORBIDDEN,
            detail="Недостаточно прав для пересчёта рейтинга матча",
        )


def _normal_pdf(x: float) -> float:
    return math.exp(-0.5 * x * x) / math.sqrt(2.0 * math.pi)


def _normal_cdf(x: float) -> float:
    return 0.5 * (1.0 + math.erf(x / math.sqrt(2.0)))


def _v_win(t: float, eps: float = 0.05) -> float:
    denom = _normal_cdf(t - eps)
    if denom <= 1e-12:
        return max(0.0, -(t - eps))
    return _normal_pdf(t - eps) / denom


def _w_win(t: float, eps: float = 0.05) -> float:
    v = _v_win(t, eps)
    return v * (v + t - eps)


def _extract_match_substitutions(match_obj: dict[str, Any]) -> list[dict[str, Any]]:
    match_id = str(match_obj.get("id") or "")
    snapshot = match_obj.get("rating_snapshot")
    if isinstance(snapshot, dict) and isinstance(snapshot.get("substitutions_credit"), list):
        return snapshot["substitutions_credit"]
    return ACTIVE_MATCH_SUBSTITUTIONS.get(match_id, []) or []


def _resolve_team_participants(
    lineups: list[dict[str, Any]],
    team_id: str,
    substitutions: list[dict[str, Any]],
) -> set[str]:
    participants = {
        str(row["player_id"])
        for row in lineups
        if str(row.get("team_id") or "") == str(team_id) and row.get("player_id") is not None
    }

    for sub in substitutions:
        if str(sub.get("team_id") or "") != str(team_id):
            continue
        starter_id = str(sub.get("starter_player_id") or "").strip()
        sub_id = str(sub.get("substitute_player_id") or "").strip()
        full_set = bool(sub.get("played_full_set", False))
        credit_id = str(
            sub.get("credit_player_id")
            or _resolve_set_credit_player(starter_id, sub_id, full_set)
        ).strip()

        if full_set:
            if starter_id:
                participants.discard(starter_id)
            if sub_id:
                participants.add(sub_id)
        else:
            # Частичная замена: зачёт партии получает основной игрок, а не заменяющий
            if starter_id:
                participants.add(starter_id)
            if credit_id:
                participants.add(credit_id)
            if sub_id and sub_id != credit_id:
                participants.discard(sub_id)

    return participants


def _compute_action_points_for_match(
    logs: list[dict[str, Any]],
    actions_by_id: dict[str, float],
) -> dict[str, float]:
    points_by_player: dict[str, float] = {}
    for log in logs:
        details = log.get("details") if isinstance(log.get("details"), dict) else {}
        if details.get("action_type") == "substitution":
            continue
        pid = log.get("player_id") or details.get("player_id")
        if not pid:
            continue
        pid_str = str(pid)
        aid_str = str(log.get("action_id") or "")
        weight = actions_by_id.get(aid_str, DEFAULT_ACTION_POINTS)
        points_by_player[pid_str] = round(points_by_player.get(pid_str, 0.0) + float(weight), 4)
    return points_by_player


async def _update_player_rating_row(
    db,
    pid: str,
    new_mu: float,
    new_sigma: float,
    new_gp: int,
    new_wins: int | None = None,
) -> None:
    payload: dict[str, Any] = {
        "mu": new_mu,
        "sigma": new_sigma,
        "games_played": new_gp,
    }
    if new_wins is not None:
        payload["wins"] = new_wins
    try:
        await _db(
            lambda: db.table("players").update(payload).eq("id", pid).execute()
        )
    except Exception:
        fallback_payload = {
            "mu": new_mu,
            "sigma": new_sigma,
            "games_played": new_gp,
        }
        await _db(
            lambda: db.table("players").update(fallback_payload).eq("id", pid).execute()
        )


async def recalculate_match_rating(
    db,
    match_obj: dict[str, Any],
    lineups: list[dict[str, Any]],
    match_logs: list[dict[str, Any]],
    actions_by_id: dict[str, float],
    players_by_id: dict[str, dict[str, Any]],
    chat_id: int | None,
    force: bool = False,
) -> dict[str, Any]:
    match_id = str(match_obj["id"])
    if match_obj.get("rating_recalculated") and not force:
        return {
            "match_id": match_id,
            "skipped": True,
            "reason": "already_recalculated",
        }

    score_a = int(match_obj.get("team_a_score") or 0)
    score_b = int(match_obj.get("team_b_score") or 0)
    if score_a == score_b:
        return {
            "match_id": match_id,
            "skipped": True,
            "reason": "draw_not_updated",
        }

    team_a_id = str(match_obj.get("team_a_id") or "")
    team_b_id = str(match_obj.get("team_b_id") or "")
    subs = _extract_match_substitutions(match_obj)

    team_a_players = list(_resolve_team_participants(lineups, team_a_id, subs))
    team_b_players = list(_resolve_team_participants(lineups, team_b_id, subs))

    if not team_a_players or not team_b_players:
        return {
            "match_id": match_id,
            "skipped": True,
            "reason": "empty_team_lineups",
        }

    if score_a > score_b:
        winners, losers = team_a_players, team_b_players
    else:
        winners, losers = team_b_players, team_a_players

    winner_set = set(winners)
    losers = [pid for pid in losers if pid not in winner_set]
    if not winners or not losers:
        return {
            "match_id": match_id,
            "skipped": True,
            "reason": "empty_team_lineups",
        }

    def get_player_stats(pid: str) -> tuple[float, float, int, int]:
        p_row = players_by_id.get(pid) or {}
        mu = float(p_row.get("mu") if p_row.get("mu") is not None else DEFAULT_MU)
        sigma = float(p_row.get("sigma") if p_row.get("sigma") is not None else DEFAULT_SIGMA)
        games_played = int(p_row.get("games_played") or 0)
        wins = int(p_row.get("wins") or 0)
        return mu, sigma, games_played, wins

    win_stats = {pid: get_player_stats(pid) for pid in winners}
    lose_stats = {pid: get_player_stats(pid) for pid in losers}

    win_mu_sum = sum(v[0] for v in win_stats.values())
    lose_mu_sum = sum(v[0] for v in lose_stats.values())
    win_var_sum = sum(v[1] ** 2 for v in win_stats.values())
    lose_var_sum = sum(v[1] ** 2 for v in lose_stats.values())

    n_total = len(winners) + len(losers)
    c_sq = n_total * (BETA ** 2) + win_var_sum + lose_var_sum
    c = math.sqrt(max(c_sq, 1e-9))
    t = (win_mu_sum - lose_mu_sum) / c

    v_val = _v_win(t)
    w_val = _w_win(t)

    action_points = _compute_action_points_for_match(match_logs, actions_by_id)
    now_iso = datetime.now(timezone.utc).isoformat()
    updated_players: list[dict[str, Any]] = []

    for pid in winners:
        mu, sigma, gp, wins = win_stats[pid]
        prior_sigma = math.sqrt(sigma ** 2 + DYNAMICS_FACTOR ** 2)
        new_mu = mu + (prior_sigma ** 2 / c) * v_val
        new_sigma = max(0.5, prior_sigma * math.sqrt(max(1.0 - (prior_sigma ** 2 / (c ** 2)) * w_val, 0.05)))
        new_gp = gp + 1
        new_wins = wins + 1

        snapshot = {
            "match_id": match_id,
            "result": "win",
            "mu_before": round(mu, 4),
            "mu_after": round(new_mu, 4),
            "sigma_before": round(sigma, 4),
            "sigma_after": round(new_sigma, 4),
            "action_points": action_points.get(pid, 0.0),
            "updated_at": now_iso,
        }

        if pid in players_by_id:
            await _update_player_rating_row(db, pid, new_mu, new_sigma, new_gp, new_wins=new_wins)
            players_by_id[pid] = {
                **players_by_id[pid],
                "mu": new_mu,
                "sigma": new_sigma,
                "games_played": new_gp,
                "wins": new_wins,
            }

        if chat_id is not None:
            await _db(
                lambda pid=pid, snapshot=snapshot: db.table("player_ratings")
                .upsert(
                    {
                        "chat_id": chat_id,
                        "player_id": pid,
                        "last_played_at": now_iso,
                        "rating_recalculated": True,
                        "rating_snapshot": snapshot,
                    },
                    on_conflict="chat_id,player_id",
                )
                .execute()
            )

        updated_players.append({"player_id": pid, **snapshot})

    for pid in losers:
        mu, sigma, gp, wins = lose_stats[pid]
        prior_sigma = math.sqrt(sigma ** 2 + DYNAMICS_FACTOR ** 2)
        new_mu = max(0.0, mu - (prior_sigma ** 2 / c) * v_val)
        new_sigma = max(0.5, prior_sigma * math.sqrt(max(1.0 - (prior_sigma ** 2 / (c ** 2)) * w_val, 0.05)))
        new_gp = gp + 1

        snapshot = {
            "match_id": match_id,
            "result": "loss",
            "mu_before": round(mu, 4),
            "mu_after": round(new_mu, 4),
            "sigma_before": round(sigma, 4),
            "sigma_after": round(new_sigma, 4),
            "action_points": action_points.get(pid, 0.0),
            "updated_at": now_iso,
        }

        if pid in players_by_id:
            await _update_player_rating_row(db, pid, new_mu, new_sigma, new_gp, new_wins=wins)
            players_by_id[pid] = {
                **players_by_id[pid],
                "mu": new_mu,
                "sigma": new_sigma,
                "games_played": new_gp,
            }

        if chat_id is not None:
            await _db(
                lambda pid=pid, snapshot=snapshot: db.table("player_ratings")
                .upsert(
                    {
                        "chat_id": chat_id,
                        "player_id": pid,
                        "last_played_at": now_iso,
                        "rating_recalculated": True,
                        "rating_snapshot": snapshot,
                    },
                    on_conflict="chat_id,player_id",
                )
                .execute()
            )

        updated_players.append({"player_id": pid, **snapshot})

    existing_snap = match_obj.get("rating_snapshot")
    match_snap = dict(existing_snap) if isinstance(existing_snap, dict) else {}
    match_snap["rating_updates"] = updated_players
    match_snap["action_points"] = action_points

    await _db(
        lambda match_snap=match_snap: db.table("game_matches")
        .update({"rating_recalculated": True, "rating_snapshot": match_snap})
        .eq("id", match_id)
        .execute()
    )

    return {
        "match_id": match_id,
        "skipped": False,
        "updated_count": len(updated_players),
        "players": updated_players,
    }


@router.post("/{game_id}/recalculate-rating")
async def recalculate_game_ratings(
    game_id: str,
    payload: RecalculateGameRatingSchema | None = None,
    allow_closed_edit: bool = Query(default=False),
    user: dict = Depends(get_current_user),
):
    await _require_rating_stats_access(game_id, user)
    db = get_db()
    game = await _ensure_game_writable(db, game_id, user.get("id"), allow_closed_edit=allow_closed_edit)
    chat_id = _game_chat_id(game)
    force = bool(payload.force) if payload else False

    try:
        matches_res, lineups_res, logs_res, actions_res = await asyncio.gather(
            _db(lambda: db.table("game_matches").select("*").eq("game_id", game_id).order("match_order").execute()),
            _db(lambda: db.table("game_lineups").select("*").eq("game_id", game_id).execute()),
            _db(lambda: db.table("game_action_logs").select("*").eq("game_id", game_id).execute()),
            _db(
                lambda: db.table("community_actions").select("id, points").eq("chat_id", chat_id).execute()
                if chat_id is not None
                else type("obj", (), {"data": []})()
            ),
        )

        finished_matches = [
            m for m in (matches_res.data or [])
            if str(m.get("match_status") or "").strip().lower() == "finished"
        ]
        lineups = lineups_res.data or []
        all_logs = logs_res.data or []
        actions_by_id = {
            str(a["id"]): float(a.get("points") if a.get("points") is not None else DEFAULT_ACTION_POINTS)
            for a in (actions_res.data or [])
            if a.get("id") is not None
        }

        player_ids = list({
            str(row["player_id"])
            for row in lineups
            if row.get("player_id") is not None
        } | {
            str(sub.get("starter_player_id"))
            for m in finished_matches
            for sub in _extract_match_substitutions(m)
            if sub.get("starter_player_id")
        } | {
            str(sub.get("substitute_player_id"))
            for m in finished_matches
            for sub in _extract_match_substitutions(m)
            if sub.get("substitute_player_id")
        })

        players_by_id: dict[str, dict[str, Any]] = {}
        if player_ids:
            players_res = await _db(
                lambda: db.table("players").select("id, mu, sigma, games_played, wins").in_("id", player_ids).execute()
            )
            for p in (players_res.data or []):
                if p.get("id") is not None:
                    players_by_id[str(p["id"])] = p

        results: list[dict[str, Any]] = []
        for match_obj in finished_matches:
            mid = str(match_obj["id"])
            m_logs = [lg for lg in all_logs if str(lg.get("match_id") or "") == mid]
            res = await recalculate_match_rating(
                db=db,
                match_obj=match_obj,
                lineups=lineups,
                match_logs=m_logs,
                actions_by_id=actions_by_id,
                players_by_id=players_by_id,
                chat_id=chat_id,
                force=force,
            )
            results.append(res)

        return {
            "success": True,
            "game_id": game_id,
            "matches_processed": len(results),
            "results": results,
        }
    except HTTPException:
        raise
    except Exception as e:
        logger.error("Error recalculating ratings for game %s: %s", game_id, e, exc_info=True)
        raise HTTPException(status_code=500, detail="Internal server error")
