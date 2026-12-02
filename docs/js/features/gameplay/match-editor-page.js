import { tg } from '../../core/telegram.js';
import { editorState, getGameId, initialGameId } from './match-editor-state.js';
import { renderAddMatchBox, syncBackLink } from './match-editor-view.js';
import {
    createMatchForDay,
    deleteActivityItem,
    deleteMatchById,
    handleSaveMatch,
    loadGameDay,
    loadGames,
    updateActivityItem,
} from './match-editor-api.js';

const handlers = {
    onSelectGame: async (gid) => {
        await loadGameDay(gid, '', handlers);
    },
    onCreateMatch: async () => {
        await createMatchForDay(handlers);
    },
    onDeleteMatch: async (mid) => {
        await deleteMatchById(mid, handlers);
    },
    onUpdateActivity: async (matchId, item, nextActionType) => {
        await updateActivityItem(matchId, item, nextActionType, handlers);
    },
    onDeleteActivity: async (matchId, item) => {
        await deleteActivityItem(matchId, item, handlers);
    },
};

document.addEventListener('DOMContentLoaded', () => {
    tg?.ready?.();
    tg?.expand?.();
    syncBackLink();

    document.getElementById('btnAddMatchToDay')?.addEventListener('click', () => {
        if (!editorState.selectedGameId) return;
        editorState.isAddingMatch = !editorState.isAddingMatch;
        renderAddMatchBox(handlers);
    });

    document.getElementById('btnSaveMatchScore')?.addEventListener('click', async () => {
        await handleSaveMatch(handlers);
    });

    document.getElementById('btnDeleteSelectedMatch')?.addEventListener('click', async () => {
        if (editorState.selectedMatchId) {
            await deleteMatchById(editorState.selectedMatchId, handlers);
        }
    });

    if (initialGameId) {
        editorState.selectedGameId = initialGameId;
        syncBackLink();
    } else if (editorState.gamesCache[0]) {
        editorState.selectedGameId = getGameId(editorState.gamesCache[0]);
    }

    loadGames(handlers);
});