from __future__ import annotations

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
) -> tuple[LineupVariantMetrics, list[BalancedTeamOut]]:
    player_team: dict[str, int] = {}
    for team_idx, members in enumerate(buckets):
        for p in members:
            player_team[p.player_id] = team_idx

    together_total = len(together_groups)
    together_satisfied = 0
    for grp in together_groups:
        ids = [pid for pid in grp if pid in player_team]
        if len(ids) <= 1:
            together_satisfied += 1
            continue
        base_team = player_team[ids[0]]
        if all(player_team[pid] == base_team for pid in ids[1:]):
            together_satisfied += 1

    apart_total = len(apart_pairs)
    apart_satisfied = 0
    for pair in apart_pairs:
        if len(pair) < 2:
            apart_satisfied += 1
            continue
        p_a, p_b = pair[0], pair[1]
        if p_a in player_team and p_b in player_team:
            if player_team[p_a] != player_team[p_b]:
                apart_satisfied += 1
        else:
            apart_satisfied += 1

    teams_out: list[BalancedTeamOut] = []
    team_mus: list[float] = []
    team_sigmas: list[float] = []
    gender_balanced = True

    for idx, members in enumerate(buckets):
        cnt = len(members)
        avg_mu = round(sum(p.mu for p in members) / cnt, 2) if cnt else 0.0
        sum_mu = round(sum(p.mu for p in members), 2)
        avg_sigma = round(sum(p.sigma for p in members) / cnt, 2) if cnt else 0.0
        males = sum(1 for p in members if p.gender == "male")
        females = sum(1 for p in members if p.gender == "female")

        if balanced_gender and abs(males - females) > 1:
            gender_balanced = False

        team_mus.append(avg_mu)
        team_sigmas.append(avg_sigma)
        teams_out.append(
            BalancedTeamOut(
                slot_index=idx,
                name=f"Команда {idx + 1}",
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
        (together_total - together_satisfied) * 25.0
        + (apart_total - apart_satisfied) * 25.0
        + (0.0 if (not balanced_gender or gender_balanced) else 15.0)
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


def build_balanced_variants(
    players: list[BalancerPlayerIn],
    teams_count: int,
    team_size: int,
    balanced_gender: bool,
    together_groups: list[list[str]],
    apart_pairs: list[list[str]],
    variants_count: int = 5,
) -> list[LineupVariantOut]:
    rng = random.Random(42)
    max_slots = teams_count * team_size
    pool = list(players[:max_slots])

    scored: list[tuple[float, LineupVariantMetrics, list[BalancedTeamOut]]] = []

    for attempt in range(90):
        ordered = list(pool)
        ordered.sort(key=lambda p: p.mu + rng.uniform(-2.5, 2.5), reverse=True)
        if attempt % 2 == 1:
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
                    len(buckets[i]),
                    rng.random() * 0.35,
                ),
            )
            buckets[target_idx].append(player)

        metrics, teams_out = _score_buckets(
            buckets=buckets,
            together_groups=together_groups,
            apart_pairs=apart_pairs,
            balanced_gender=balanced_gender,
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
        if len(unique_variants) >= variants_count:
            break

    while len(unique_variants) < variants_count and scored:
        _, metrics, teams_out = scored[len(unique_variants) % len(scored)]
        unique_variants.append((metrics, teams_out))

    titles = [
        "Ровный баланс по μ",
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
        for i, (metrics, teams_out) in enumerate(unique_variants[:variants_count])
    ]