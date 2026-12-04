export function isClosedStatusValue(val) {
  const st = String(val || "").trim().toLowerCase();
  return (
    st === "closed" ||
    st === "finished" ||
    st === "completed" ||
    st === "закрыта" ||
    st === "закрыт" ||
    st === "завершена" ||
    st === "завершён"
  );
}

export function isClosedGame(g) {
  return Boolean(
    g?.closed ||
      g?.is_closed ||
      isClosedStatusValue(g?.status) ||
      isClosedStatusValue(g?.match_status) ||
      isClosedStatusValue(g?.state)
  );
}

export function normalizeNullableId(val) {
  if (val === undefined || val === null) return null;
  const str = String(val).trim();
  return str === "" ? null : str;
}

function parseActivityPoints(act, fallback = 1) {
  const raw = act?.points ?? act?.weight ?? act?.value;
  if (raw === "" || raw === null || raw === undefined) return fallback;
  const num = Number(raw);
  return Number.isFinite(num) ? num : fallback;
}

export function normalizeActivitiesList(rawActs) {
  if (!Array.isArray(rawActs)) return [];
  return rawActs.map((act, idx) => {
    const rawPlayerId = act?.player_id ?? act?.playerId ?? act?.player?.id ?? null;
    return {
      id: String(act?.id ?? act?.activity_id ?? `act_${idx}`),
      title: String(act?.title ?? act?.name ?? act?.activity_name ?? `Активность #${idx + 1}`),
      playerId:
        rawPlayerId !== null && rawPlayerId !== undefined && String(rawPlayerId).trim() !== ""
          ? String(rawPlayerId).trim()
          : null,
      playerName: String(
        act?.player_name ?? act?.playerName ?? act?.player?.name ?? act?.username ?? ""
      ),
      points: parseActivityPoints(act, 1),
    };
  });
}

export function formatMatchScore(match) {
  const scoreA =
    match?.score_a ?? match?.scoreA ?? match?.home_score ?? match?.team_a_score ?? null;
  const scoreB =
    match?.score_b ?? match?.scoreB ?? match?.away_score ?? match?.team_b_score ?? null;
  if (scoreA !== null && scoreA !== undefined && scoreB !== null && scoreB !== undefined) {
    return `${scoreA} : ${scoreB}`;
  }
  return String(match?.score || "").trim();
}

export function normalizeMatchesForGame(g, gameId) {
  const rawItems = Array.isArray(g?.matches)
    ? g.matches
    : Array.isArray(g?.games)
      ? g.games
      : Array.isArray(g?.sub_games)
        ? g.sub_games
        : [];

  return rawItems.map((item, sIdx) => {
    const id = String(item?.id ?? item?.match_id ?? `${gameId}_match_${sIdx}`);
    const title = String(
      item?.title ||
        item?.name ||
        (item?.team_a && item?.team_b ? `${item.team_a} — ${item.team_b}` : `Матч #${sIdx + 1}`)
    );
    const startTime = String(item?.start_time || item?.time || "");
    const endTime = String(item?.end_time || "");
    const timeRange = [startTime, endTime].filter(Boolean).join(" – ");
    const scoreText = formatMatchScore(item);
    const itemClosed = isClosedGame(item);
    const status = item?.status || item?.match_status || (itemClosed ? "closed" : "active");
    const statusText =
      item?.statusText ||
      (item?.status === "closed" ||
      item?.status === "finished" ||
      item?.match_status === "finished" ||
      itemClosed
        ? "Завершена"
        : "Активна");

    const activities = normalizeActivitiesList(
      item?.activities || item?.match_activities || item?.actions || []
    );

    const metaParts = [
      timeRange || g?.date || "",
      scoreText ? `Счёт: ${scoreText}` : "",
      `${activities.length} акт.`,
    ].filter(Boolean);

    return {
      ...item,
      id,
      gameId: String(gameId),
      title,
      startTime,
      endTime,
      scoreText,
      status,
      statusText,
      activities,
      meta: metaParts.join(" · "),
    };
  });
}

export function normalizeGames(list) {
  if (!Array.isArray(list)) return [];
  const mapped = list.map((g, idx) => {
    const rawId = g?._gid ?? g?.id ?? g?.game_id;
    const id =
      rawId !== undefined && rawId !== null && String(rawId).trim() !== ""
        ? String(rawId).trim()
        : `game_${idx}`;
    const title = g?.title || g?.name || g?.date || `Игра #${idx + 1}`;
    const meta = [g?.date, g?.time || g?.start_time].filter(Boolean).join(" · ");
    const closed = isClosedGame(g);
    const matches = normalizeMatchesForGame(g, id);

    return {
      ...g,
      _gid: id,
      _title: title,
      _meta: meta,
      _closed: closed,
      _statusLabel: closed ? "Завершена" : "Активна",
      _matches: matches,
    };
  });

  // Актуальные игровые дни всегда вверху
  return [...mapped.filter((g) => !g._closed), ...mapped.filter((g) => g._closed)];
}