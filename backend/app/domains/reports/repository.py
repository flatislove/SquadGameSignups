from __future__ import annotations

from collections import defaultdict
import json
import logging
from typing import Any, Dict, List, Optional, Set
from uuid import UUID

from sqlalchemy import text
from sqlalchemy.ext.asyncio import AsyncSession

logger = logging.getLogger(__name__)


def _normalize_uuid_str(value: Any) -> str:
    if value is None:
        return ""
    if isinstance(value, UUID):
        return str(value)
    cleaned = str(value).strip()
    if not cleaned:
        return ""
    return str(UUID(cleaned))


def _normalize_username(value: Any) -> Optional[str]:
    if value is None:
        return None
    cleaned = str(value).strip().lstrip("@").strip()
    return cleaned or None


def _normalize_title(value: Any, fallback: str) -> str:
    if value is None:
        return fallback
    cleaned = " ".join(str(value).strip().split())
    return cleaned or fallback


def _safe_int(value: Any, default: int = 0) -> int:
    if value is None or isinstance(value, bool):
        return default
    try:
        return int(value)
    except (TypeError, ValueError):
        return default


def _parse_details_dict(raw: Any) -> Dict[str, Any]:
    if isinstance(raw, dict):
        return raw
    if isinstance(raw, str) and raw.strip():
        try:
            parsed = json.loads(raw)
            if isinstance(parsed, dict):
                return parsed
        except (ValueError, TypeError):
            pass
    return {}


class ReportsRepository:
    def __init__(self, session: AsyncSession) -> None:
        self._session = session

    async def resolve_community_player_id(
        self,
        community_id: str | UUID,
        tg_user_id: int,
    ) -> Optional[str]:
        cid = _normalize_uuid_str(community_id)
        sql = text("""
            SELECT p.id
            FROM public.players p
            WHERE p.community_id = CAST(:community_id AS uuid)
              AND p.telegram_id = :tg_user_id
            ORDER BY p.is_active DESC, p.created_at ASC, p.id ASC
            LIMIT 1
        """)
        row = (
            await self._session.execute(
                sql,
                {
                    "community_id": cid,
                    "tg_user_id": int(tg_user_id),
                },
            )
        ).first()
        if row is None or row[0] is None:
            return None
        return _normalize_uuid_str(row[0])

    async def list_community_games(self, community_id: str | UUID) -> List[Dict[str, Any]]:
        cid = _normalize_uuid_str(community_id)
        sql = text("""
            SELECT id, title, game_date, start_time, end_time, status::text AS status
            FROM public.games
            WHERE community_id = CAST(:community_id AS uuid)
            ORDER BY game_date DESC, created_at DESC, id DESC
        """)
        rows = (await self._session.execute(sql, {"community_id": cid})).mappings().all()
        items: List[Dict[str, Any]] = []
        for r in rows:
            game_date_str = r["game_date"].isoformat() if r["game_date"] else ""
            raw_status = r["status"]
            items.append(
                {
                    "id": _normalize_uuid_str(r["id"]),
                    "title": _normalize_title(r["title"], f"Игра {game_date_str}".strip() or "Игра"),
                    "game_date": game_date_str,
                    "start_time": r["start_time"].isoformat() if r["start_time"] else None,
                    "end_time": r["end_time"].isoformat() if r["end_time"] else None,
                    "status": str(raw_status).strip().lower() if raw_status is not None else None,
                }
            )
        return items

    async def list_community_matches(self, community_id: str | UUID) -> List[Dict[str, Any]]:
        cid = _normalize_uuid_str(community_id)
        sql = text("""
            SELECT
                m.id,
                m.game_id,
                m.team_a_id,
                m.team_b_id,
                m.team_a_score,
                m.team_b_score,
                m.match_status::text AS match_status
            FROM public.game_matches m
            JOIN public.games g ON g.id = m.game_id
            WHERE g.community_id = CAST(:community_id AS uuid)
        """)
        rows = (await self._session.execute(sql, {"community_id": cid})).mappings().all()
        return [
            {
                "id": _normalize_uuid_str(r["id"]),
                "game_id": _normalize_uuid_str(r["game_id"]),
                "team_a_id": _normalize_uuid_str(r["team_a_id"]),
                "team_b_id": _normalize_uuid_str(r["team_b_id"]),
                "team_a_score": max(0, _safe_int(r["team_a_score"], 0)),
                "team_b_score": max(0, _safe_int(r["team_b_score"], 0)),
                "match_status": str(r["match_status"]).strip().lower() if r["match_status"] else "",
            }
            for r in rows
        ]

    async def get_signup_player_ids_by_game(self, community_id: str | UUID) -> Dict[str, Set[str]]:
        cid = _normalize_uuid_str(community_id)
        sql = text("""
            SELECT gs.game_id, gs.player_id
            FROM public.game_signups gs
            JOIN public.games g ON g.id = gs.game_id
            WHERE g.community_id = CAST(:community_id AS uuid)
              AND COALESCE(gs.signup_status::text, '') <> 'cancelled'
        """)
        rows = (await self._session.execute(sql, {"community_id": cid})).mappings().all()
        result: Dict[str, Set[str]] = defaultdict(set)
        for r in rows:
            gid = _normalize_uuid_str(r["game_id"])
            pid = _normalize_uuid_str(r["player_id"])
            if gid and pid:
                result[gid].add(pid)
        return result

    async def get_teams_by_game(self, community_id: str | UUID) -> Dict[str, List[Dict[str, Any]]]:
        cid = _normalize_uuid_str(community_id)
        sql = text("""
            SELECT
                t.id AS team_id,
                t.game_id,
                t.name,
                COALESCE(
                    array_agg(l.player_id::text) FILTER (WHERE l.player_id IS NOT NULL),
                    ARRAY[]::text[]
                ) AS player_ids
            FROM public.game_teams t
            JOIN public.games g ON g.id = t.game_id
            LEFT JOIN public.game_lineups l ON l.team_id = t.id AND l.game_id = t.game_id
            WHERE g.community_id = CAST(:community_id AS uuid)
            GROUP BY t.id, t.game_id, t.name
        """)
        rows = (await self._session.execute(sql, {"community_id": cid})).mappings().all()
        result: Dict[str, List[Dict[str, Any]]] = defaultdict(list)
        for r in rows:
            gid = _normalize_uuid_str(r["game_id"])
            tid = _normalize_uuid_str(r["team_id"])
            if not gid or not tid:
                continue
            normalized_pids = list(
                dict.fromkeys(
                    _normalize_uuid_str(pid)
                    for pid in (r["player_ids"] or [])
                    if _normalize_uuid_str(pid)
                )
            )
            result[gid].append(
                {
                    "id": tid,
                    "name": _normalize_title(r["name"], "Команда"),
                    "player_ids": normalized_pids,
                }
            )
        return result

    async def get_game(
        self,
        community_id: str | UUID,
        game_id: str | UUID,
    ) -> Optional[Dict[str, Any]]:
        cid = _normalize_uuid_str(community_id)
        gid = _normalize_uuid_str(game_id)
        sql = text("""
            SELECT id, title, game_date, start_time, end_time, status::text AS status
            FROM public.games
            WHERE id = CAST(:game_id AS uuid) AND community_id = CAST(:community_id AS uuid)
            LIMIT 1
        """)
        row = (
            await self._session.execute(sql, {"game_id": gid, "community_id": cid})
        ).mappings().first()
        if row is None:
            return None

        game_date_str = row["game_date"].isoformat() if row["game_date"] else ""
        raw_status = row["status"]
        return {
            "id": _normalize_uuid_str(row["id"]),
            "title": _normalize_title(row["title"], f"Игра {game_date_str}".strip() or "Игра"),
            "game_date": game_date_str,
            "start_time": row["start_time"].isoformat() if row["start_time"] else None,
            "end_time": row["end_time"].isoformat() if row["end_time"] else None,
            "status": str(raw_status).strip().lower() if raw_status is not None else None,
        }

    async def get_game_teams_with_rosters(self, game_id: str | UUID) -> List[Dict[str, Any]]:
        gid = _normalize_uuid_str(game_id)
        sql = text("""
            SELECT
                t.id AS team_id,
                t.name AS team_name,
                p.id AS player_id,
                p.name AS player_name,
                p.telegram_username
            FROM public.game_teams t
            LEFT JOIN public.game_lineups l ON l.team_id = t.id AND l.game_id = t.game_id
            LEFT JOIN public.players p ON p.id = l.player_id
            WHERE t.game_id = CAST(:game_id AS uuid)
            ORDER BY t.created_at ASC, t.id ASC, p.name NULLS LAST, p.id NULLS LAST
        """)
        rows = (await self._session.execute(sql, {"game_id": gid})).mappings().all()
        teams_order: List[str] = []
        teams_data: Dict[str, Dict[str, Any]] = {}
        seen_roster_ids: Dict[str, Set[str]] = defaultdict(set)

        for r in rows:
            tid = _normalize_uuid_str(r["team_id"])
            if not tid:
                continue
            if tid not in teams_data:
                teams_order.append(tid)
                teams_data[tid] = {
                    "id": tid,
                    "name": _normalize_title(r["team_name"], "Команда"),
                    "roster": [],
                }
            pid = _normalize_uuid_str(r["player_id"])
            if pid and pid not in seen_roster_ids[tid]:
                seen_roster_ids[tid].add(pid)
                teams_data[tid]["roster"].append(
                    {
                        "id": pid,
                        "name": _normalize_title(r["player_name"], "Игрок"),
                        "username": _normalize_username(r["telegram_username"]),
                    }
                )
        return [teams_data[tid] for tid in teams_order]

    async def get_game_action_logs(self, game_id: str | UUID) -> List[Dict[str, Any]]:
        gid = _normalize_uuid_str(game_id)
        sql = text("""
            SELECT
                gal.id,
                gal.player_id,
                p.name AS player_name,
                p.telegram_username,
                ca.title AS action_title,
                ca.points,
                gal.details
            FROM public.game_action_logs gal
            JOIN public.community_actions ca ON ca.id = gal.action_id
            LEFT JOIN public.players p ON p.id = gal.player_id
            WHERE gal.game_id = CAST(:game_id AS uuid)
            ORDER BY gal.created_at DESC, gal.id DESC
        """)
        rows = (await self._session.execute(sql, {"game_id": gid})).mappings().all()
        return [
            {
                "id": _normalize_uuid_str(r["id"]),
                "player_id": _normalize_uuid_str(r["player_id"]),
                "player_name": _normalize_title(r["player_name"], ""),
                "username": _normalize_username(r["telegram_username"]),
                "action_title": _normalize_title(r["action_title"], "Действие"),
                "points": r["points"],
                "details": _parse_details_dict(r["details"]),
            }
            for r in rows
        ]

    async def get_matches_for_game_day(
        self,
        community_id: str | UUID,
        game_id: str | UUID,
        game_date: str,
    ) -> List[Dict[str, Any]]:
        cid = _normalize_uuid_str(community_id)
        gid = _normalize_uuid_str(game_id)
        clean_date = (game_date or "").strip()
        sql = text("""
            SELECT
                m.id,
                m.game_id,
                m.team_a_id,
                m.team_b_id,
                m.team_a_score,
                m.team_b_score,
                m.match_status::text AS match_status
            FROM public.game_matches m
            JOIN public.games g ON g.id = m.game_id
            WHERE g.community_id = CAST(:community_id AS uuid)
              AND (
                  g.id = CAST(:game_id AS uuid)
                  OR (:game_date <> '' AND g.game_date = CAST(:game_date AS date))
              )
        """)
        rows = (
            await self._session.execute(
                sql,
                {"community_id": cid, "game_id": gid, "game_date": clean_date},
            )
        ).mappings().all()
        return [
            {
                "id": _normalize_uuid_str(r["id"]),
                "game_id": _normalize_uuid_str(r["game_id"]),
                "team_a_id": _normalize_uuid_str(r["team_a_id"]),
                "team_b_id": _normalize_uuid_str(r["team_b_id"]),
                "team_a_score": max(0, _safe_int(r["team_a_score"], 0)),
                "team_b_score": max(0, _safe_int(r["team_b_score"], 0)),
                "match_status": str(r["match_status"]).strip().lower() if r["match_status"] else "",
            }
            for r in rows
        ]
