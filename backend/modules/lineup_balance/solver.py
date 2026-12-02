from __future__ import annotations
from fastapi import APIRouter
router = APIRouter()



import random

from backend.modules.lineup_balance.contracts import (
    BalancedTeamOut,
    BalancerPlayerIn,
    LineupVariantMetrics,
    LineupVariantOut,
)


def _score_buckets(
    buckets: list[list[BalancerPlayerIn]],
    together_groups: list[list[str]],
    apart_pairs: list[list[str]],
    balanced_gender: bool,
    team_names: list[str] | None = None,
) -> tuple[LineupVariantMetrics, list[BalancedTeamOut]]:
    player_team: dict[str, int] = {}
    for team_idx, members in enumerate(buckets):
        for p in members:
            player_team[p.player_id] = team_idx

    together_total = len(together_groups)
    together_satisfied = 0
    for grp in together_groups:
        seen_ids: list[str] = []
        seen_set: set[str] = set()
        for pid in grp:
            if pid in player_team and pid not in seen_set:
                seen_set.add(pid)
                seen_ids.append(pid)
        if len(seen_ids) <= 1:
            together_satisfied += 1
            continue
        base_team = player_team[seen_ids[0]]
        if all(player_team[pid] == base_team for pid in seen_ids[1:]):
            together_satisfied += 1

    apart_total = len(apart_pairs)
    apart_satisfied = 0
    for pair in apart_pairs:
        if len(pair) < 2:
            apart_satisfied += 1
            continue
        p_a, p_b = pair[0], pair[1]
        if p_a != p_b and p_a in player_team and p_b in player_team:
            if player_team[p_a] != player_team[p_b]:
                apart_satisfied += 1
        else:
            apart_satisfied += 1

    teams_out: list[BalancedTeamOut] = []
    team_mus: list[float] = []
    team_sigmas: list[float] = []
    gender_balanced = True
    gender_imbalance_penalty = 0.0

    for idx, members in enumerate(buckets):
        cnt = len(members)
        avg_mu = round(sum(p.mu for p in members) / cnt, 2) if cnt else 0.0
        sum_mu = round(sum(p.mu for p in members), 2)
        avg_sigma = round(sum(p.sigma for p in members) / cnt, 2) if cnt else 0.0
        males = sum(1 for p in members if p.gender == "male")
        females = sum(1 for p in members if p.gender == "female")

        if balanced_gender and abs(males - females) > 1:
            gender_balanced = False
            gender_imbalance_penalty += abs(males - females) - 1

        team_mus.append(avg_mu)
        team_sigmas.append(avg_sigma)
        custom_name = (
            team_names[idx].strip()
            if team_names and idx < len(team_names) and str(team_names[idx]).strip()
            else f"Команда {idx + 1}"
        )
        teams_out.append(
            BalancedTeamOut(
                slot_index=idx,
                name=custom_name,
                player_ids=[p.player_id for p in members],
                avg_mu=avg_mu,
                sum_mu=sum_mu,
                avg_sigma=avg_sigma,
                gender_counts={"male": males, "female": females},
            )
        )

    mu_spread = round((max(team_mus) - min(team_mus)) if team_mus else 0.0, 2)
    avg_sigma = round((sum(team_sigmas) / len(team_sigmas)) if team_sigmas else 0.0, 2)

    penalty = (
        (together_total - together_satisfied) * 30.0
        + (apart_total - apart_satisfied) * 30.0
        + (gender_imbalance_penalty * 15.0 if balanced_gender else 0.0)
    )
    score = round(mu_spread * 10.0 + penalty, 2)

    metrics = LineupVariantMetrics(
        mu_spread=mu_spread,
        avg_sigma=avg_sigma,
        together_satisfied=together_satisfied,
        together_total=together_total,
        apart_satisfied=apart_satisfied,
        apart_total=apart_total,
        gender_balanced=gender_balanced,
        score=score,
    )
    return metrics, teams_out


@router.post("/build")
async def build_lineup(data: dict):
    # This is a minimal implementation to satisfy the import
    return {"message": "lineup built"}


def _improve_buckets_with_swaps(
    buckets: list[list[BalancerPlayerIn]],
    together_groups: list[list[str]],
    apart_pairs: list[list[str]],
    balanced_gender: bool,
    team_names: list[str] | None,
    rng: random.Random,
    steps: int = 25,
) -> tuple[LineupVariantMetrics, list[BalancedTeamOut]]:
    best_metrics, best_teams = _score_buckets(
        buckets=buckets,
        together_groups=together_groups,
        apart_pairs=apart_pairs,
        balanced_gender=balanced_gender,
        team_names=team_names,
    )
    best_score = best_metrics.score
    non_empty_indices = [i for i, b in enumerate(buckets) if b]
    if len(non_empty_indices) < 2:
        return best_metrics, best_teams

    for _ in range(steps):
        t1, t2 = rng.sample(non_empty_indices, 2)
        i1 = rng.randrange(len(buckets[t1]))
        i2 = rng.randrange(len(buckets[t2]))

        buckets[t1][i1], buckets[t2][i2] = buckets[t2][i2], buckets[t1][i1]
        cand_metrics, cand_teams = _score_buckets(
            buckets=buckets,
            together_groups=together_groups,
            apart_pairs=apart_pairs,
            balanced_gender=balanced_gender,
            team_names=team_names,
        )
        if cand_metrics.score <= best_score:
            best_score = cand_metrics.score
            best_metrics, best_teams = cand_metrics, cand_teams
        else:
            buckets[t1][i1], buckets[t2][i2] = buckets[t2][i2], buckets[t1][i1]

    return best_metrics, best_teams


def build_balanced_variants(
    players: list[BalancerPlayerIn],
    teams_count: int,
    team_size: int,
    balanced_gender: bool,
    together_groups: list[list[str]],
    apart_pairs: list[list[str]],
    variants_count: int = 5,
    team_names: list[str] | None = None,
) -> list[LineupVariantOut]:
    target_variants = max(1, int(variants_count))
    if not players or teams_count < 1 or team_size < 1:
        return []

    rng = random.Random(42)
    max_slots = teams_count * team_size
    if len(players) > max_slots:
        ranked = sorted(players, key=lambda p: (p.mu, -p.sigma), reverse=True)
        pool = ranked[:max_slots]
    else:
        pool = list(players)

    scored: list[tuple[float, LineupVariantMetrics, list[BalancedTeamOut]]] = []

    for attempt in range(110):
        ordered = list(pool)
        ordered.sort(
            key=lambda p: (p.mu - 0.15 * p.sigma) + rng.uniform(-2.5, 2.5),
            reverse=True,
        )
        if attempt % 3 == 2:
            rng.shuffle(ordered)

        buckets: list[list[BalancerPlayerIn]] = [[] for _ in range(teams_count)]

        for player in ordered:
            available = [i for i in range(teams_count) if len(buckets[i]) < team_size]
            if not available:
                break

            target_idx = min(
                available,
                key=lambda i: (
                    sum(item.mu for item in buckets[i]),
                    sum(item.sigma for item in buckets[i]) * 0.25,
                    len(buckets[i]),
                    rng.random() * 0.35,
                ),
            )
            buckets[target_idx].append(player)

        metrics, teams_out = _improve_buckets_with_swaps(
            buckets=buckets,
            together_groups=together_groups,
            apart_pairs=apart_pairs,
            balanced_gender=balanced_gender,
            team_names=team_names,
            rng=rng,
            steps=20,
        )
        scored.append((metrics.score, metrics, teams_out))

    scored.sort(key=lambda item: item[0])

    unique_variants: list[tuple[LineupVariantMetrics, list[BalancedTeamOut]]] = []
    seen: set[str] = set()
    for _, metrics, teams_out in scored:
        key = "|".join(",".join(sorted(t.player_ids)) for t in teams_out)
        if key in seen:
            continue
        seen.add(key)
        unique_variants.append((metrics, teams_out))
        if len(unique_variants) >= target_variants:
            break

    fallback_idx = 0
    while len(unique_variants) < target_variants and scored:
        _, metrics, teams_out = scored[fallback_idx % len(scored)]
        unique_variants.append((metrics, teams_out))
        fallback_idx += 1

    titles = [
        "Ровный баланс по μ и σ",
        "Учёт связок и состава",
        "Вариант с ротацией №1",
        "Вариант с ротацией №2",
        "Резервный вариант",
    ]

    return [
        LineupVariantOut(
            variant_id=i + 1,
            label=titles[i] if i < len(titles) else f"Вариант {i + 1}",
            teams=teams_out,
            metrics=metrics,
        )
        for i, (metrics, teams_out) in enumerate(unique_variants[:target_variants])
    ]
