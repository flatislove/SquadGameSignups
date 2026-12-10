from __future__ import annotations

from collections import defaultdict
from typing import Any, Dict, List, Optional, Set
from uuid import UUID

from sqlalchemy import text
from sqlalchemy.ext.asyncio import AsyncSession


class ReportsRepository:
    def __init__(self, session: AsyncSession) -> None:
        self._session = session

    async def resolve_community_player_id(
        self,
        community_id: str | UUID,
        tg_user_id: int,
    ) -> Optional[str]:
        sql = text("""
            SELECT p.id
            FROM public.players p
            LEFT JOIN public.users u ON u.id = p.user_id
            WHERE p.community_id = CAST(:community_id AS uuid)
              AND (
                  p.telegram_id = :tg_user_id
                  OR u.tg_user_id = :tg_user_id
              )
            ORDER BY p.is_active DESC, p.created_at ASC
            LIMIT 1
        """)
        row = (
            await self._session.execute(
                sql,
                {
                    "community_id": str(community_id),
                    "tg_user_id": tg_user_id,
                },
            )
        ).first()
        return str(row[0]) if row and row[0] is not None else None

    async def list_community_games(self, community_id: str) -> List[Dict[str, Any]]:
        sql = text("""
            SELECT id, title, game_date, start_time, end_time, status::text AS status
            FROM public.games
            WHERE community_id = CAST(:community_id AS uuid)
            ORDER BY game_date DESC, created_at DESC
        """)
        rows = (await self._session.execute(sql, {"community_id": community_id})).mappings().all()
        return [
            {
                "id": str(r["id"]),
                "title": r["title"] or f"Игра {r['game_date']}",
                "game_date": r["game_date"].isoformat() if r["game_date"] else "",
                "start_time": r["start_time"].isoformat() if r["start_time"] else None,
                "end_time": r["end_time"].isoformat() if r["end_time"] else None,
                "status": r["status"],
            }
            for r in rows
        ]

    async def list_community_matches(self, community_id: str) -> List[Dict[str, Any]]:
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
        rows = (await self._session.execute(sql, {"community_id": community_id})).mappings().all()
        return [
            {
                "id": str(r["id"]),
                "game_id": str(r["game_id"]),
                "team_a_id": str(r["team_a_id"]),
                "team_b_id": str(r["team_b_id"]),
                "team_a_score": int(r["team_a_score"] or 0),
                "team_b_score": int(r["team_b_score"] or 0),
                "match_status": r["match_status"],
            }
            for r in rows
        ]

    async def get_signup_player_ids_by_game(self, community_id: str) -> Dict[str, Set[str]]:
        sql = text("""
            SELECT game_id, player_id
            FROM public.game_signups
            WHERE community_id = CAST(:community_id AS uuid)
              AND signup_status <> 'cancelled'
        """)
        rows = (await self._session.execute(sql, {"community_id": community_id})).mappings().all()
        result: Dict[str, Set[str]] = defaultdict(set)
        for r in rows:
            result[str(r["game_id"])].add(str(r["player_id"]))
        return result

    async def get_teams_by_game(self, community_id: str) -> Dict[str, List[Dict[str, Any]]]:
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
        rows = (await self._session.execute(sql, {"community_id": community_id})).mappings().all()
        result: Dict[str, List[Dict[str, Any]]] = defaultdict(list)
        for r in rows:
            result[str(r["game_id"])].append(
                {
                    "id": str(r["team_id"]),
                    "name": r["name"],
                    "player_ids": list(r["player_ids"] or []),
                }
            )
        return result

    async def get_game(self, community_id: str, game_id: str) -> Optional[Dict[str, Any]]:
        sql = text("""
            SELECT id, title, game_date, start_time, end_time, status::text AS status
            FROM public.games
            WHERE id = CAST(:game_id AS uuid) AND community_id = CAST(:community_id AS uuid)
            LIMIT 1
        """)
        row = (
            await self._session.execute(sql, {"game_id": game_id, "community_id": community_id})
        ).mappings().first()
        if not row:
            return None
        return {
            "id": str(row["id"]),
            "title": row["title"] or f"Игра {row['game_date']}",
            "game_date": row["game_date"].isoformat() if row["game_date"] else "",
            "start_time": row["start_time"].isoformat() if row["start_time"] else None,
            "end_time": row["end_time"].isoformat() if row["end_time"] else None,
            "status": row["status"],
        }

    async def get_game_teams_with_rosters(self, game_id: str) -> List[Dict[str, Any]]:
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
            ORDER BY t.created_at, p.name NULLS LAST
        """)
        rows = (await self._session.execute(sql, {"game_id": game_id})).mappings().all()
        teams_order: List[str] = []
        teams_data: Dict[str, Dict[str, Any]] = {}
        for r in rows:
            tid = str(r["team_id"])
            if tid not in teams_data:
                teams_order.append(tid)
                teams_data[tid] = {
                    "id": tid,
                    "name": r["team_name"],
                    "roster": [],
                }
            if r["player_id"]:
                teams_data[tid]["roster"].append(
                    {
                        "id": str(r["player_id"]),
                        "name": r["player_name"] or "Игрок",
                        "username": r["telegram_username"],
                    }
                )
        return [teams_data[tid] for tid in teams_order]

    async def get_game_action_logs(self, game_id: str) -> List[Dict[str, Any]]:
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
            ORDER BY gal.created_at DESC
        """)
        rows = (await self._session.execute(sql, {"game_id": game_id})).mappings().all()
        return [
            {
                "id": str(r["id"]),
                "player_id": str(r["player_id"]) if r["player_id"] else "",
                "player_name": r["player_name"] or "",
                "username": r["telegram_username"],
                "action_title": r["action_title"],
                "points": r["points"],
                "details": r["details"] or {},
            }
            for r in rows
        ]

    async def get_matches_for_game_day(
        self,
        community_id: str,
        game_id: str,
        game_date: str,
    ) -> List[Dict[str, Any]]:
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
                {"community_id": community_id, "game_id": game_id, "game_date": game_date},
            )
        ).mappings().all()
        return [
            {
                "id": str(r["id"]),
                "game_id": str(r["game_id"]),
                "team_a_id": str(r["team_a_id"]),
                "team_b_id": str(r["team_b_id"]),
                "team_a_score": int(r["team_a_score"] or 0),
                "team_b_score": int(r["team_b_score"] or 0),
                "match_status": r["match_status"],
            }
            for r in rows
        ]
