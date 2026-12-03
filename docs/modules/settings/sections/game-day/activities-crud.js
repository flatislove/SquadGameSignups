import { apiRequest } from "../../../../shared/api/client.js";
import { normalizeActivitiesList } from "./helpers.js";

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

    async _persistSelectedGameActivities(nextRawActivities) {
      if (!this.selectedDay || !this.selectedGame) return;
      const gameId = String(this.selectedGame.id);
      const normalizedActs = normalizeActivitiesList(nextRawActivities);

      if (typeof apiRequest === "function") {
        try {
          await apiRequest(
            `/api/games/${encodeURIComponent(this.selectedDay._gid)}/matches/${encodeURIComponent(gameId)}/activities`,
            {
              method: "PUT",
              body: {
                activities: normalizedActs.map((a) => ({
                  id: a.id,
                  title: a.title,
                  player_name: a.playerName,
                  points: a.points,
                })),
              },
            }
          );
        } catch {
          // сохраняем в состоянии игры при отсутствии отдельного эндпоинта
        }
      }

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
      if (!this.selectedGame || this.savingActivityForm) return;
      const cleanTitle = String(this.activityForm.title || "").trim();
      if (!cleanTitle) {
        this.activityFormError = "Укажите название активности";
        return;
      }

      this.savingActivityForm = true;
      this.activityFormError = "";
      const isEdit = Boolean(this.activityForm.id);
      const actId = isEdit
        ? String(this.activityForm.id)
        : `act_${Date.now()}_${this.gameActivities.length + 1}`;
      const pts = Number(this.activityForm.points);

      const nextItem = {
        id: actId,
        title: cleanTitle,
        playerName: String(this.activityForm.playerName || "").trim(),
        points: Number.isFinite(pts) ? pts : 1,
      };

      const currentActs = Array.isArray(this.selectedGame.activities)
        ? this.selectedGame.activities
        : [];
      const nextList = isEdit
        ? currentActs.map((a) => (String(a.id) === actId ? nextItem : a))
        : [...currentActs, nextItem];

      try {
        await this._persistSelectedGameActivities(nextList);
        this.activityFormOpen = false;
        this.activityForm = createEmptyActivityForm();
      } catch (err) {
        this.activityFormError = err?.message || "Не удалось сохранить активность";
      } finally {
        this.savingActivityForm = false;
      }
    },

    async deleteActivity(activity) {
      if (!this.selectedGame || !activity || this.deletingActivityId) return;
      const actId = String(activity.id);
      this.deletingActivityId = actId;
      this.activityFormError = "";

      const nextList = (this.selectedGame.activities || []).filter(
        (a) => String(a.id) !== actId
      );

      try {
        await this._persistSelectedGameActivities(nextList);
      } catch (err) {
        this.activityFormError = err?.message || "Не удалось удалить активность";
      } finally {
        this.deletingActivityId = null;
      }
    },
  };
}