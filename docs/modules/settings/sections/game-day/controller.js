import { normalizeNullableId, normalizeGames } from "./helpers.js";
import { createNavigationMethods } from "./navigation.js";
import { createEmptyGameForm, createGamesCrudMethods } from "./games-crud.js";
import { createEmptyActivityForm, createActivitiesCrudMethods } from "./activities-crud.js";

export function createGameDaySectionFactory(getContext) {
  const navMethods = createNavigationMethods();
  const gamesCrudMethods = createGamesCrudMethods();
  const activitiesCrudMethods = createActivitiesCrudMethods();

  return () => {
    const { draft, state } = getContext();
    const initialDraft = draft?.gameDay && typeof draft.gameDay === "object" ? draft.gameDay : {};
    const normalized = normalizeGames(state?.games);
    const catalogActivities = Array.isArray(state?.activities) ? state.activities : [];
    const catalogPlayers = Array.isArray(state?.players) ? state.players : [];
    const initialDayId = normalizeNullableId(initialDraft.selectedGameDayId);
    const initialGameId = normalizeNullableId(initialDraft.selectedGameId);

    return {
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

      ...navMethods,
      ...gamesCrudMethods,
      ...activitiesCrudMethods,
    };
  };
}