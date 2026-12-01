import { tg } from '../core/tg.js';
import { mountBalanceModal } from './balance_modal.js';
import {
    lineupState,
    resetLineupState,
    getPlayerKey,
    formatErrorMessage,
    resolveGameId,
    detectAllowClosedEdit,
    detectFromGroup,
    showStatus,
} from './lineup-store.js';
import {
    loadGamesList,
    loadActivitiesForGameAndGroup,
    loadMatchData,
    saveTeamsAndLineups,
} from './lineup-api.js';
import {
    setupBackButton,
    refreshDayRecordsView,
    applyBalancedVariant,
    handleAddTeam,
    handleResetLineups,
    renderTeamsAndPlayers,
} from './lineup-ui.js';

function getMatchCallbacks() {
    return {
        onRendered: renderTeamsAndPlayers,
        onActivitiesLoaded: (summary) => refreshDayRecordsView(summary),
    };
}

async function init() {
    try {
        tg?.ready?.();
        tg?.expand?.();

        lineupState.hasStartapp = detectFromGroup();
        lineupState.allowClosedEdit = detectAllowClosedEdit();
        lineupState.currentGameId = resolveGameId();

        setupBackButton();
        renderTeamsAndPlayers();
        refreshDayRecordsView();

        mountBalanceModal({
            triggerBtnId: 'btnAutoSplitIcon',
            getGameId: () => lineupState.currentGameId,
            getGroupId: () => lineupState.currentGroupId,
            getTeamNames: () => lineupState.teams.map((t, idx) => (t.name || '').trim() || `Команда ${idx + 1}`),
            getUnassignedPlayerIds: () => lineupState.allPlayers
                .map((p, idx) => (!p.teamKey ? getPlayerKey(p, idx) : null))
                .filter(Boolean),
            getInitialConfig: () => ({
                teamsCount: lineupState.teams.length,
                teamSize: Math.max(
                    1,
                    Math.ceil((lineupState.allPlayers.length || 12) / Math.max(2, lineupState.teams.length))
                ),
            }),
            getPlayers: () => lineupState.allPlayers.map((p, idx) => {
                const key = getPlayerKey(p, idx);
                return {
                    player_id: key,
                    identity_key: key,
                    name: p.name,
                    gender: p.gender || 'unknown',
                    mu: Number.isFinite(p.mu) ? p.mu : 25.0,
                    sigma: Number.isFinite(p.sigma) ? p.sigma : 8.333,
                };
            }),
            onSelectVariant: applyBalancedVariant,
        });

        document.getElementById('btnAddTeam')?.addEventListener('click', handleAddTeam);
        document.getElementById('btnResetLineups')?.addEventListener('click', handleResetLineups);
        document.getElementById('btnSaveTeams')?.addEventListener('click', () => {
            saveTeamsAndLineups(renderTeamsAndPlayers);
        });
        document.getElementById('gameSelect')?.addEventListener('change', async (e) => {
            lineupState.currentGameId = e.target.value || null;
            lineupState.selectedPlayerKey = null;
            setupBackButton();
            if (lineupState.currentGameId) {
                await loadMatchData(lineupState.currentGameId, getMatchCallbacks());
            } else {
                lineupState.currentGroupId = null;
                resetLineupState();
                renderTeamsAndPlayers();
                await loadActivitiesForGameAndGroup(null, null, (summary) => refreshDayRecordsView(summary));
            }
        });

        if (lineupState.currentGameId) {
            await loadMatchData(lineupState.currentGameId, getMatchCallbacks());
        } else {
            await loadGamesList();
        }
    } catch (err) {
        console.error(err);
        showStatus('Ошибка инициализации: ' + formatErrorMessage(err), true);
    }
}

if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', init);
} else {
    init();
}