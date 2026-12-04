import { apiRequest } from "../../../../shared/api/client.js";
import { normalizeNullableId, normalizeGames, normalizeActivitiesList } from "./helpers.js";
import { createNavigationMethods } from "./navigation.js";
import { createEmptyGameForm, createGamesCrudMethods } from "./games-crud.js";
import { createEmptyActivityForm, createActivitiesCrudMethods } from "./activities-crud.js";

function toSafeArray(val) {
  return Array.isArray(val) ? val : [];
}

function resolveComponentChatId(component, state) {
  const raw =
    component?.chatId ??
    component?.selectedDay?.chat_id ??
    component?.selectedDay?.chatId ??
    state?.chatId ??
    state?.chat_id ??
    null;
  if (raw === undefined || raw === null || raw === "") return null;
  const num = Number(raw);
  return Number.isFinite(num) && num !== 0 ? Math.trunc(num) : raw;
}

export function createGameDaySectionFactory(getContext) {
  const navMethods = createNavigationMethods();
  const gamesCrudMethods = createGamesCrudMethods();
  const activitiesCrudMethods = createActivitiesCrudMethods();

  return () => {
    const ctx = typeof getContext === "function" ? getContext() : {};
    const draft = ctx?.draft && typeof ctx.draft === "object" ? ctx.draft : {};
    const state = ctx?.state && typeof ctx.state === "object" ? ctx.state : {};
    const initialDraft = draft?.gameDay && typeof draft.gameDay === "object" ? draft.gameDay : {};
    const normalized = normalizeGames(toSafeArray(state?.games));
    const catalogActivities = toSafeArray(state?.activities);
    const catalogPlayers = toSafeArray(state?.players);
    const initialDayId = normalizeNullableId(initialDraft.selectedGameDayId);
    const initialGameId =
      initialDayId !== null ? normalizeNullableId(initialDraft.selectedGameId) : null;

    return {
      chatId: state?.chatId ?? state?.chat_id ?? null,
      level: initialGameId !== null ? 3 : initialDayId !== null ? 2 : 1,
      selectedGameDayId: initialDayId,
      selectedGameId: initialGameId,
      confirmCloseId: normalizeNullableId(initialDraft.confirmCloseId),
      games: normalized,
      availableActivities: catalogActivities,
      availablePlayers: catalogPlayers,

      gameFormOpen: false,
      gameForm: createEmptyGameForm(),
      gameFormError: "",
      savingGameForm: false,
      deletingGameId: null,

      activityFormOpen: false,
      activityForm: createEmptyActivityForm(),
      activityFormError: "",
      savingActivityForm: false,
      deletingActivityId: null,

      matchModalOpen: false,
      editingMatchId: null,
      matchTitle: "",
      matchStartTime: "",
      matchEndTime: "",
      matchScore: "",
      matchStatus: "active",
      matchError: "",
      savingMatch: false,

      activitiesModalOpen: false,
      activeMatchId: null,
      matchActivitiesDraft: [],
      newActivityTitle: "",
      newActivityPlayer: "",
      newActivityPoints: 1,
      activitiesError: "",
      savingActivities: false,

      openMatchModal(match = null) {
        this.matchError = "";
        if (match) {
          this.editingMatchId = String(match.id);
          this.matchTitle = match.title || match.name || "";
          this.matchStartTime = match.start_time || match.startTime || "";
          this.matchEndTime = match.end_time || match.endTime || "";
          this.matchScore = match.score || "";
          this.matchStatus = match.status || match.match_status || "active";
        } else {
          this.editingMatchId = null;
          this.matchTitle = "";
          this.matchStartTime = "";
          this.matchEndTime = "";
          this.matchScore = "";
          this.matchStatus = "active";
        }
        this.matchModalOpen = true;
      },

      closeMatchModal() {
        if (this.savingMatch) return;
        this.matchModalOpen = false;
        this.editingMatchId = null;
        this.matchError = "";
      },

      async saveMatchModal() {
        if (!this.selectedDay || this.savingMatch) return;
        const cleanTitle = String(this.matchTitle || "").trim();
        if (!cleanTitle) {
          this.matchError = "Укажите название матча";
          return;
        }

        this.savingMatch = true;
        this.matchError = "";
        const isEdit = Boolean(this.editingMatchId);
        const matchId = isEdit ? String(this.editingMatchId) : null;
        const chatId = resolveComponentChatId(this, state);
        const query = chatId !== null ? { chat_id: chatId } : undefined;
        const payload = {
          title: cleanTitle,
          start_time: String(this.matchStartTime || "").trim() || null,
          end_time: String(this.matchEndTime || "").trim() || null,
          score: String(this.matchScore || "").trim(),
          match_status: this.matchStatus || "active",
        };

        try {
          const dayIdEnc = encodeURIComponent(String(this.selectedDay._gid));
          const res = isEdit
            ? await apiRequest(
                `/api/games/${dayIdEnc}/matches/${encodeURIComponent(matchId)}`,
                { method: "PATCH", query, body: payload }
              )
            : await apiRequest(`/api/games/${dayIdEnc}/matches`, {
                method: "POST",
                query,
                body: payload,
              });

          const savedMatch = res?.match && typeof res.match === "object" ? res.match : res;
          const currentMatches = toSafeArray(this.selectedDay._matches);
          const nextMatches = isEdit
            ? currentMatches.map((m) =>
                String(m.id) === matchId
                  ? this._refreshMatchMeta({ ...m, ...payload, ...savedMatch, id: matchId })
                  : m
              )
            : [
                ...currentMatches,
                this._refreshMatchMeta({
                  id: String(savedMatch?.id ?? `match_${Date.now()}`),
                  ...payload,
                  ...savedMatch,
                  activities: [],
                }),
              ];

          this._syncGameInStoreAndList({
            ...this.selectedDay,
            _matches: nextMatches,
            matches: nextMatches,
          });
          this.matchModalOpen = false;
          this.editingMatchId = null;
        } catch (err) {
          this.matchError = err?.message || "Не удалось сохранить матч";
        } finally {
          this.savingMatch = false;
        }
      },

      openActivitiesModal(match) {
        if (!match) return;
        this._refreshCatalogsFromStore();
        this.activitiesError = "";
        this.activeMatchId = String(match.id);
        this.matchActivitiesDraft = normalizeActivitiesList(match.activities || []);
        this.newActivityTitle =
          this.availableActivities[0]?.title || this.availableActivities[0]?.name || "";
        this.newActivityPlayer =
          this.availablePlayers[0]?.name || this.availablePlayers[0]?.full_name || "";
        this.newActivityPoints = 1;
        this.activitiesModalOpen = true;
      },

      closeActivitiesModal() {
        if (this.savingActivities) return;
        this.activitiesModalOpen = false;
        this.activeMatchId = null;
        this.matchActivitiesDraft = [];
        this.activitiesError = "";
      },

      addDraftActivity() {
        const title = String(this.newActivityTitle || "").trim();
        if (!title) {
          this.activitiesError = "Укажите название активности";
          return;
        }
        const pts = Number(this.newActivityPoints);
        this.activitiesError = "";
        this.matchActivitiesDraft = [
          ...this.matchActivitiesDraft,
          {
            id: `act_${Date.now()}_${this.matchActivitiesDraft.length + 1}`,
            title,
            playerName: String(this.newActivityPlayer || "").trim(),
            points: Number.isFinite(pts) ? pts : 1,
          },
        ];
        this.newActivityTitle = "";
        this.newActivityPoints = 1;
      },

      removeDraftActivity(activityId) {
        this.matchActivitiesDraft = this.matchActivitiesDraft.filter(
          (a) => String(a.id) !== String(activityId)
        );
      },

      async saveActivitiesModal() {
        if (!this.selectedDay || !this.activeMatchId || this.savingActivities) return;
        this.savingActivities = true;
        this.activitiesError = "";
        const matchId = String(this.activeMatchId);
        const normalized = normalizeActivitiesList(this.matchActivitiesDraft);
        const chatId = resolveComponentChatId(this, state);
        const query = chatId !== null ? { chat_id: chatId } : undefined;

        try {
          const dayIdEnc = encodeURIComponent(String(this.selectedDay._gid));
          const matchIdEnc = encodeURIComponent(matchId);
          for (const act of normalized) {
            await apiRequest(`/api/games/${dayIdEnc}/matches/${matchIdEnc}/activities`, {
              method: "POST",
              query,
              body: {
                title: act.title,
                player_name: act.playerName,
                points: act.points,
              },
            });
          }

          const nextMatches = toSafeArray(this.selectedDay._matches).map((m) =>
            String(m.id) === matchId
              ? this._refreshMatchMeta({ ...m, activities: normalized })
              : m
          );
          this._syncGameInStoreAndList({
            ...this.selectedDay,
            _matches: nextMatches,
            matches: nextMatches,
          });
          this.activitiesModalOpen = false;
          this.activeMatchId = null;
          this.matchActivitiesDraft = [];
        } catch (err) {
          this.activitiesError = err?.message || "Не удалось сохранить активности";
        } finally {
          this.savingActivities = false;
        }
      },

      ...navMethods,
      ...gamesCrudMethods,
      ...activitiesCrudMethods,
    };
  };
}