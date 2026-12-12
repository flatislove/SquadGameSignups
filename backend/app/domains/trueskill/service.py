from __future__ import annotations

import itertools
import logging
import math
import uuid
from typing import Iterable

from backend.app.domains.trueskill.schemas import (
    RatingPlayer,
    SetMatchOutcome,
    TeamBalanceResult,
    UpdatedRating,
)

logger = logging.getLogger(__name__)

DEFAULT_MU = 25.0
DEFAULT_SIGMA = 8.333
BETA = DEFAULT_SIGMA / 2.0
TAU = DEFAULT_SIGMA / 100.0
MIN_SIGMA = 0.5
_EXACT_SEARCH_MAX_PLAYERS = 12


def _normal_pdf(x: float) -> float:
    return math.exp(-0.5 * x * x) / math.sqrt(2.0 * math.pi)


def _normal_cdf(x: float) -> float:
    return 0.5 * (1.0 + math.erf(x / math.sqrt(2.0)))


def _v_win(diff: float, draw_margin: float) -> float:
    denom = _normal_cdf(diff - draw_margin)
    if denom <= 1e-12:
        return -diff + draw_margin
    return _normal_pdf(diff - draw_margin) / denom


def _w_win(diff: float, draw_margin: float) -> float:
    v = _v_win(diff, draw_margin)
    return v * (v + diff - draw_margin)


def _unique_ids(user_ids: list[uuid.UUID]) -> list[uuid.UUID]:
    seen: set[uuid.UUID] = set()
    result: list[uuid.UUID] = []
    for uid in user_ids:
        if uid not in seen:
            seen.add(uid)
            result.append(uid)
    return result


def _deduplicate_players(players: list[RatingPlayer]) -> list[RatingPlayer]:
    seen: set[uuid.UUID] = set()
    unique: list[RatingPlayer] = []
    for player in players:
        if player.user_id not in seen:
            seen.add(player.user_id)
            unique.append(player)
    return unique


class TrueSkillBalancer:
    """Чистая логика балансировки 3 команд и обновления mu/sigma без обращения к БД."""

    def __init__(
        self,
        beta: float = BETA,
        tau: float = TAU,
    ) -> None:
        if beta <= 0.0:
            raise ValueError("beta must be positive")
        if tau < 0.0:
            raise ValueError("tau must be non-negative")
        self.beta = float(beta)
        self.tau = float(tau)

    @staticmethod
    def _team_strength(players: list[RatingPlayer]) -> float:
        if not players:
            return 0.0
        return sum(float(p.mu) for p in players) / len(players)

    def _snake_draft(self, ordered: list[RatingPlayer]) -> TeamBalanceResult:
        buckets: list[list[RatingPlayer]] = [[], [], []]
        for idx, player in enumerate(ordered):
            cycle = idx // 3
            pos = idx % 3
            bucket_idx = pos if cycle % 2 == 0 else (2 - pos)
            buckets[bucket_idx].append(player)

        teams_list = [[p.user_id for p in b] for b in buckets]
        ratings = [round(self._team_strength(b), 4) for b in buckets]
        spread_val = round(max(ratings) - min(ratings), 4) if ratings else 0.0
        return TeamBalanceResult(
            teams=teams_list,
            team_ratings=ratings,
            rating_spread=spread_val,
        )

    def balance_three_teams(self, players: list[RatingPlayer]) -> TeamBalanceResult:
        """Делит список игроков на 3 сбалансированные команды по TrueSkill (mu и sigma)."""
        unique_players = _deduplicate_players(players)
        if not unique_players:
            return TeamBalanceResult(teams=[], team_ratings=[], rating_spread=0.0)

        ordered = sorted(
            unique_players,
            key=lambda p: (p.conservative_rating, p.mu, str(p.user_id)),
            reverse=True,
        )
        n = len(ordered)

        if n < 3 or n > _EXACT_SEARCH_MAX_PLAYERS:
            return self._snake_draft(ordered)

        best_split: tuple[list[RatingPlayer], list[RatingPlayer], list[RatingPlayer]] | None = None
        best_score: tuple[float, float] | None = None

        base_sizes = [n // 3 + (1 if i < n % 3 else 0) for i in range(3)]
        indices = list(range(n))

        for c0 in itertools.combinations(indices, base_sizes[0]):
            s0 = set(c0)
            rem1 = [i for i in indices if i not in s0]
            for c1 in itertools.combinations(rem1, base_sizes[1]):
                s1 = set(c1)
                c2 = [i for i in rem1 if i not in s1]

                t0 = [ordered[i] for i in c0]
                t1 = [ordered[i] for i in c1]
                t2 = [ordered[i] for i in c2]

                str0 = self._team_strength(t0)
                str1 = self._team_strength(t1)
                str2 = self._team_strength(t2)

                spread = max(str0, str1, str2) - min(str0, str1, str2)
                sigma_imbalance = (
                    abs(sum(p.sigma for p in t0) - sum(p.sigma for p in t1))
                    + abs(sum(p.sigma for p in t1) - sum(p.sigma for p in t2))
                )
                score = (spread, sigma_imbalance)
                if best_score is None or score < best_score:
                    best_score = score
                    best_split = (t0, t1, t2)

        if best_split is None:
            return self._snake_draft(ordered)

        teams_list = [[p.user_id for p in t] for t in best_split]
        ratings = [round(self._team_strength(t), 4) for t in best_split]
        spread_val = round(max(ratings) - min(ratings), 4) if ratings else 0.0
        return TeamBalanceResult(
            teams=teams_list,
            team_ratings=ratings,
            rating_spread=spread_val,
        )

    def update_after_set(
        self,
        players_by_id: dict[uuid.UUID, RatingPlayer],
        outcome: SetMatchOutcome,
    ) -> dict[uuid.UUID, UpdatedRating]:
        """Обновляет mu и sigma участников двух играющих команд после сета."""
        unique_a = _unique_ids(outcome.team_a_user_ids)
        unique_b = _unique_ids(outcome.team_b_user_ids)

        overlap = set(unique_a) & set(unique_b)
        if overlap:
            logger.warning(
                "Overlapping players between team A and team B ignored: %s",
                sorted(str(uid) for uid in overlap),
            )
            unique_a = [uid for uid in unique_a if uid not in overlap]
            unique_b = [uid for uid in unique_b if uid not in overlap]

        team_a = [players_by_id[uid] for uid in unique_a if uid in players_by_id]
        team_b = [players_by_id[uid] for uid in unique_b if uid in players_by_id]
        if not team_a or not team_b or outcome.score_a == outcome.score_b:
            return {}

        a_won = outcome.score_a > outcome.score_b
        winners = team_a if a_won else team_b
        losers = team_b if a_won else team_a

        w_sigmas = [math.sqrt(p.sigma * p.sigma + self.tau * self.tau) for p in winners]
        l_sigmas = [math.sqrt(p.sigma * p.sigma + self.tau * self.tau) for p in losers]

        w_mu_sum = sum(float(p.mu) for p in winners)
        l_mu_sum = sum(float(p.mu) for p in losers)

        c_sq = (
            sum(s * s for s in w_sigmas)
            + sum(s * s for s in l_sigmas)
            + (len(winners) + len(losers)) * (self.beta * self.beta)
        )
        if c_sq <= 1e-24:
            return {}
        c = math.sqrt(c_sq)
        if c <= 1e-12:
            return {}

        diff = (w_mu_sum - l_mu_sum) / c
        draw_margin = 0.0

        v = _v_win(diff, draw_margin)
        w = _w_win(diff, draw_margin)

        updated: dict[uuid.UUID, UpdatedRating] = {}

        for player, sig_tau in zip(winners, w_sigmas):
            delta_mu = (sig_tau * sig_tau / c) * v
            new_sigma = max(
                MIN_SIGMA,
                sig_tau * math.sqrt(max(0.05, 1.0 - (sig_tau * sig_tau / c_sq) * w)),
            )
            new_mu = round(float(player.mu) + delta_mu, 4)
            updated[player.user_id] = UpdatedRating(
                user_id=player.user_id,
                mu=new_mu,
                sigma=round(new_sigma, 4),
                delta_mu=round(delta_mu, 4),
            )

        for player, sig_tau in zip(losers, l_sigmas):
            delta_mu = -(sig_tau * sig_tau / c) * v
            new_sigma = max(
                MIN_SIGMA,
                sig_tau * math.sqrt(max(0.05, 1.0 - (sig_tau * sig_tau / c_sq) * w)),
            )
            new_mu = round(float(player.mu) + delta_mu, 4)
            updated[player.user_id] = UpdatedRating(
                user_id=player.user_id,
                mu=new_mu,
                sigma=round(new_sigma, 4),
                delta_mu=round(delta_mu, 4),
            )

        return updated

    def recalculate_outcomes(
        self,
        players_by_id: dict[uuid.UUID, RatingPlayer],
        outcomes: Iterable[SetMatchOutcome],
    ) -> dict[uuid.UUID, UpdatedRating]:
        """Последовательно пересчитывает рейтинги по списку исходов матчей/сетов."""
        working_players = dict(players_by_id)
        final_updates: dict[uuid.UUID, UpdatedRating] = {}

        for outcome in outcomes:
            step_updates = self.update_after_set(working_players, outcome)
            for uid, upd in step_updates.items():
                current = working_players[uid]
                working_players[uid] = RatingPlayer(
                    user_id=current.user_id,
                    mu=upd.mu,
                    sigma=upd.sigma,
                )
                final_updates[uid] = UpdatedRating(
                    user_id=uid,
                    mu=upd.mu,
                    sigma=upd.sigma,
                    delta_mu=round(upd.mu - float(players_by_id[uid].mu), 4),
                )

        return final_updates
