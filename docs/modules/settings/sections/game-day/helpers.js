import { gamesApi } from "./api.js";
import { apiRequest } from "../../../../shared/api/client.js";

function unwrapEntity(item, keys = []) {
  if (!item || typeof item !== "object") return item;
  for (const key of keys) {
    if (item[key] && typeof item[key] === "object") {
      return item[key];
    }
  }
  return item;
}

export function normalizeSubGame(rawItem, idx = 0) {
  const item = unwrapEntity(rawItem, ["match", "sub_game", "game"]);
  const scoreFromParts =
    item?.team_a_score !== undefined && item?.team_b_score !== undefined
      ? `${item.team_a_score}:${item.team_b_score}`
      : "";

  return {
    id: String(item?.id ?? item?.match_id ?? item?.sub_game_id ?? `sub_${idx}`),
    title: String(
      item?.title ||
        item?.name ||
        (item?.team_a && item?.team_b ? `${item.team_a} — ${item.team_b}` : `Игра #${idx + 1}`)
    ),
    score: String(item?.score ?? scoreFromParts ?? "").trim(),
    status: String(item?.status ?? item?.match_status ?? "active"),
    raw: item,
  };
}

export function normalizeGameActivity(rawAct, idx = 0) {
  const act = unwrapEntity(rawAct, ["activity", "log", "item"]);
  const rawPts = act?.points ?? act?.weight ?? act?.value ?? 1;
  const numPts = Number(rawPts);
  return {
    id: String(act?.id ?? act?.activity_id ?? `act_${idx}`),
    title: String(act?.title ?? act?.name ?? act?.activity_name ?? `Активность #${idx + 1}`),
    playerName: String(
      act?.player_name ?? act?.playerName ?? act?.player?.name ?? act?.username ?? ""
    ),
    points: Number.isFinite(numPts) ? numPts : 1,
    raw: act,
  };
}

export function extractSubGamesList(gameDay) {
  const raw = Array.isArray(gameDay?.sub_games)
    ? gameDay.sub_games
    : Array.isArray(gameDay?.matches)
      ? gameDay.matches
      : Array.isArray(gameDay?.games)
        ? gameDay.games
        : [];
  return raw.map((item, idx) => normalizeSubGame(item, idx));
}

export function extractActivitiesFromSubGame(subGame) {
  const raw = Array.isArray(subGame?.raw?.activities)
    ? subGame.raw.activities
    : Array.isArray(subGame?.raw?.match_activities)
      ? subGame.raw.match_activities
      : Array.isArray(subGame?.raw?.actions)
        ? subGame.raw.actions
        : [];
  return raw.map((item, idx) => normalizeGameActivity(item, idx));
}

export async function requestSubGames(gameDayId, chatId) {
  if (typeof gamesApi?.listSubGames === "function") {
    const res = await gamesApi.listSubGames(gameDayId, chatId);
    return Array.isArray(res?.games)
      ? res.games
      : Array.isArray(res?.matches)
        ? res.matches
        : Array.isArray(res)
          ? res
          : [];
  }
  if (typeof apiRequest === "function") {
    const query = chatId ? `?chat_id=${encodeURIComponent(String(chatId))}` : "";
    const res = await apiRequest(
      `/api/games/${encodeURIComponent(String(gameDayId))}/matches${query}`,
      { method: "GET" }
    ).catch(() => null);
    if (Array.isArray(res?.matches)) return res.matches;
    if (Array.isArray(res?.games)) return res.games;
    if (Array.isArray(res)) return res;
  }
  return null;
}

export async function requestSaveSubGame(gameDayId, subGameId, payload, chatId) {
  const isEdit = Boolean(subGameId);
  if (isEdit && typeof gamesApi?.updateSubGame === "function") {
    return gamesApi.updateSubGame(gameDayId, subGameId, payload, chatId);
  }
  if (!isEdit && typeof gamesApi?.createSubGame === "function") {
    return gamesApi.createSubGame(gameDayId, payload, chatId);
  }
  if (typeof apiRequest === "function") {
    const query = chatId ? `?chat_id=${encodeURIComponent(String(chatId))}` : "";
    return isEdit
      ? apiRequest(
          `/api/games/${encodeURIComponent(String(gameDayId))}/matches/${encodeURIComponent(String(subGameId))}${query}`,
          { method: "PATCH", body: payload }
        )
      : apiRequest(`/api/games/${encodeURIComponent(String(gameDayId))}/matches${query}`, {
          method: "POST",
          body: payload,
        });
  }
  return { id: subGameId || `sub_${Date.now()}`, ...payload };
}

export async function requestDeleteSubGame(gameDayId, subGameId, chatId) {
  if (typeof gamesApi?.deleteSubGame === "function") {
    return gamesApi.deleteSubGame(gameDayId, subGameId, chatId);
  }
  if (typeof apiRequest === "function") {
    const query = chatId ? `?chat_id=${encodeURIComponent(String(chatId))}` : "";
    await apiRequest(
      `/api/games/${encodeURIComponent(String(gameDayId))}/matches/${encodeURIComponent(String(subGameId))}${query}`,
      { method: "DELETE" }
    );
  }
}

export async function requestSaveSubGameActivity(gameDayId, subGameId, activityId, payload, chatId) {
  const isEdit = Boolean(activityId);
  if (isEdit && typeof gamesApi?.updateMatchActivity === "function") {
    return gamesApi.updateMatchActivity(gameDayId, subGameId, activityId, payload, chatId);
  }
  if (!isEdit && typeof gamesApi?.createMatchActivity === "function") {
    return gamesApi.createMatchActivity(gameDayId, subGameId, payload, chatId);
  }
  if (typeof apiRequest === "function") {
    const query = chatId ? `?chat_id=${encodeURIComponent(String(chatId))}` : "";
    const base = `/api/games/${encodeURIComponent(String(gameDayId))}/matches/${encodeURIComponent(String(subGameId))}/activities`;
    return isEdit
      ? apiRequest(`${base}/${encodeURIComponent(String(activityId))}${query}`, {
          method: "PATCH",
          body: payload,
        })
      : apiRequest(`${base}${query}`, {
          method: "POST",
          body: payload,
        });
  }
  return { id: activityId || `act_${Date.now()}`, ...payload };
}

export async function requestDeleteSubGameActivity(gameDayId, subGameId, activityId, chatId) {
  if (typeof gamesApi?.deleteMatchActivity === "function") {
    return gamesApi.deleteMatchActivity(gameDayId, subGameId, activityId, chatId);
  }
  if (typeof apiRequest === "function") {
    const query = chatId ? `?chat_id=${encodeURIComponent(String(chatId))}` : "";
    await apiRequest(
      `/api/games/${encodeURIComponent(String(gameDayId))}/matches/${encodeURIComponent(String(subGameId))}/activities/${encodeURIComponent(String(activityId))}${query}`,
      { method: "DELETE" }
    );
  }
}