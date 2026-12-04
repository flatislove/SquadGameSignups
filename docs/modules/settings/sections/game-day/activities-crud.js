import { apiRequest } from "../../../../shared/api/client.js";
import { normalizeActivitiesList } from "./helpers.js";

const ACTIVE_GROUP_STORAGE_KEY = "activeGroupId";

function resolveChatId(ctx) {
  const candidate =
    ctx?.chatId ??
    ctx?.selectedDay?.chat_id ??
    ctx?.selectedDay?.chatId ??
    (typeof window !== "undefined"
      ? window.Alpine?.store?.("app")?.chatId ??
        (() => {
          try {
            return window.localStorage?.getItem(ACTIVE_GROUP_STORAGE_KEY) ?? null;
          } catch {
            return null;
          }
        })()
      : null);

  if (candidate === undefined || candidate === null || candidate === "") {
    return null;
  }
  const num = Number(candidate);
  return Number.isFinite(num) && num !== 0 ? Math.trunc(num) : candidate;
}

function unwrapActivityResponse(res, fallbackItem) {
  const raw = res?.activity && typeof res.activity === "object" ? res.activity : res;
  if (!raw || typeof raw !== "object") return fallbackItem;
  const pts = Number(raw.points ?? fallbackItem.points ?? 1);
  return {
    ...fallbackItem,
    ...raw,
    id: String(raw.id ?? raw.activity_id ?? fallbackItem.id),
    title: String(raw.title ?? raw.name ?? fallbackItem.title),
    playerName: String(raw.player_name ?? raw.playerName ?? fallbackItem.playerName ?? ""),
    points: Number.isFinite(pts) ? pts : fallbackItem.points,
  };
}

export function createEmptyActivityForm(defaultTitle = "", defaultPlayer = "") {
  return {
    id: null,
    title: defaultTitle || "",
    playerName: defaultPlayer || "",
    points: 1,
  };
}

export function createActivitiesCrudMethods() {
  return {
    openCreateActivityForm() {
      this._refreshCatalogsFromStore();
      this.activityFormError = "";
      const defaultActivity =
        this.availableActivities[0]?.title || this.availableActivities[0]?.name || "";
      const defaultPlayer =
        this.availablePlayers[0]?.name || this.availablePlayers[0]?.full_name || "";
      this.activityForm = createEmptyActivityForm(defaultActivity, defaultPlayer);
      this.activityFormOpen = true;
    },

    startEditActivity(activity) {
      if (!activity) return;
      this._refreshCatalogsFromStore();
      this.activityFormError = "";
      this.activityForm = {
        id: String(activity.id),
        title: activity.title || activity.name || "",
        playerName: activity.playerName || activity.player_name || "",
        points: Number(activity.points ?? 1),
      };
      this.activityFormOpen = true;
    },

    cancelActivityForm() {
      if (this.savingActivityForm) return;
      this.activityFormOpen = false;
      this.activityFormError = "";
      this.activityForm = createEmptyActivityForm();
    },

    _syncSelectedGameActivitiesInState(nextRawActivities) {
      if (!this.selectedDay || !this.selectedGame) return;
      const gameId = String(this.selectedGame.id);
      const normalizedActs = normalizeActivitiesList(nextRawActivities);

      const nextMatches = (this.selectedDay._matches || []).map((m) => {
        if (String(m.id) !== gameId) return m;
        return this._refreshMatchMeta({
          ...m,
          activities: normalizedActs,
        });
      });

      this._syncGameInStoreAndList({
        ...this.selectedDay,
        _matches: nextMatches,
        matches: nextMatches,
      });
    },

    async saveActivityForm() {
      if (!this.selectedDay || !this.selectedGame || this.savingActivityForm) return;
      const cleanTitle = String(this.activityForm.title || "").trim();
      if (!cleanTitle) {
        this.activityFormError = "Укажите название активности";
        return;
      }

      this.savingActivityForm = true;
      this.activityFormError = "";

      const isEdit = Boolean(this.activityForm.id);
      const tempId = isEdit
        ? String(this.activityForm.id)
        : `act_${Date.now()}_${this.gameActivities.length + 1}`;
      const pts = Number(this.activityForm.points);
      const points = Number.isFinite(pts) ? pts : 1;
      const playerName = String(this.activityForm.playerName || "").trim();

      const draftItem = {
        id: tempId,
        title: cleanTitle,
        playerName,
        points,
      };

      const apiPayload = {
        title: cleanTitle,
        player_name: playerName,
        points,
      };

      const gameDayId = encodeURIComponent(String(this.selectedDay._gid));
      const matchId = encodeURIComponent(String(this.selectedGame.id));
      const chatId = resolveChatId(this);
      const query = chatId !== null ? { chat_id: chatId } : undefined;

      let savedItem = draftItem;

      if (typeof apiRequest === "function") {
        try {
          const res = isEdit
            ? await apiRequest(
                `/api/games/${gameDayId}/matches/${matchId}/activities/${encodeURIComponent(tempId)}`,
                { method: "PATCH", query, body: apiPayload }
              )
            : await apiRequest(`/api/games/${gameDayId}/matches/${matchId}/activities`, {
                method: "POST",
                query,
                body: apiPayload,
              });
          savedItem = unwrapActivityResponse(res, draftItem);
        } catch {
          // сохраняем в локальном состоянии при недоступности эндпоинта
        }
      }

      const currentActs = Array.isArray(this.selectedGame.activities)
        ? this.selectedGame.activities
        : [];
      const nextList = isEdit
        ? currentActs.map((a) => (String(a.id) === tempId ? savedItem : a))
        : [...currentActs, savedItem];

      try {
        this._syncSelectedGameActivitiesInState(nextList);
        this.activityFormOpen = false;
        this.activityForm = createEmptyActivityForm();
      } catch (err) {
        this.activityFormError = err?.message || "Не удалось сохранить активность";
      } finally {
        this.savingActivityForm = false;
      }
    },

    async deleteActivity(activity) {
      if (!this.selectedDay || !this.selectedGame || !activity || this.deletingActivityId) return;
      const actId = String(activity.id);
      this.deletingActivityId = actId;
      this.activityFormError = "";

      const gameDayId = encodeURIComponent(String(this.selectedDay._gid));
      const matchId = encodeURIComponent(String(this.selectedGame.id));
      const chatId = resolveChatId(this);
      const query = chatId !== null ? { chat_id: chatId } : undefined;

      if (typeof apiRequest === "function") {
        try {
          await apiRequest(
            `/api/games/${gameDayId}/matches/${matchId}/activities/${encodeURIComponent(actId)}`,
            { method: "DELETE", query }
          );
        } catch {
          // удаляем из локального состояния при недоступности эндпоинта
        }
      }

      const nextList = (this.selectedGame.activities || []).filter(
        (a) => String(a.id) !== actId
      );

      try {
        this._syncSelectedGameActivitiesInState(nextList);
      } catch (err) {
        this.activityFormError = err?.message || "Не удалось удалить активность";
      } finally {
        this.deletingActivityId = null;
      }
    },
  };
}