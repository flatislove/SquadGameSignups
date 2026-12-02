import { apiFetch } from '../../core/api.js';
import { tg, getStartParam } from '../../core/telegram.js';
import { getMatchState, initMatchView } from './gameplay-view.js';
import { initMatchControls } from './gameplay-controls.js';
import { escapeHtml } from '../../core/ui.js';

const GAME_PREFIX = 'game_';
let controlsInitialized = false;
let gameSelectBound = false;

function readStartParam() {
    return typeof getStartParam === 'function'
        ? (getStartParam() || tg?.initDataUnsafe?.start_param || '')
        : (tg?.initDataUnsafe?.start_param || '');
}

function getActiveMatchId() {
    return window.CURRENT_MATCH_ID || null;
}

function setActiveMatchId(matchId) {
    window.CURRENT_MATCH_ID = matchId ? String(matchId) : null;
}

function setClosedEditBanner(text) {
    const box = document.getElementById('closedEditBanner');
    if (!box) return;
    if (!text) {
        box.classList.remove('is-visible');
        box.textContent = '';
        return;
    }
    box.classList.add('is-visible');
    box.textContent = text;
}

async function resolveGameScoreboardMode(gameId, chatId) {
    let groupUseScoreboard = true;
    if (chatId != null && String(chatId).trim() !== '') {
        try {
            const gSettings = await apiFetch(`/api/groups/${encodeURIComponent(String(chatId))}/settings`);
            if (typeof gSettings?.use_scoreboard === 'boolean') {
                groupUseScoreboard = gSettings.use_scoreboard;
            } else if (typeof gSettings?.settings?.use_scoreboard === 'boolean') {
                groupUseScoreboard = gSettings.settings.use_scoreboard;
            }
        } catch (_) {
            groupUseScoreboard = true;
        }
    }

    if (!groupUseScoreboard) {
        return { useScoreboard: false, hasBoundDevice: false, enabled: false };
    }

    let hasBoundDevice = false;
    try {
        const devRes = await apiFetch(`/api/scoreboard/devices?active_game_id=${encodeURIComponent(String(gameId))}`);
        const devices = Array.isArray(devRes?.scoreboards)
            ? devRes.scoreboards
            : (Array.isArray(devRes) ? devRes : []);
        hasBoundDevice = devices.length > 0;
    } catch (_) {
        hasBoundDevice = false;
    }

    return {
        useScoreboard: true,
        hasBoundDevice,
        enabled: hasBoundDevice,
    };
}

function applyScoreboardMode(matchObj, scoreboardMode = null) {
    const modeEnabled = scoreboardMode ? Boolean(scoreboardMode.enabled) : true;
    const showScore = modeEnabled && (matchObj ? Boolean(matchObj.show_score_on_screen ?? true) : true);
    const scoreCenter = document.getElementById('matchScoreCenter');
    if (scoreCenter) {
        scoreCenter.classList.toggle('is-scoreboard-hidden', !showScore);
    }

    const matchState = getMatchState();
    if (matchState) {
        if (scoreboardMode) {
            matchState.useScoreboard = Boolean(scoreboardMode.useScoreboard);
            matchState.hasBoundScoreboard = Boolean(scoreboardMode.hasBoundDevice);
        }
        matchState.showScoreOnScreen = showScore;
    }
}

function renderLiveMatchesBar(liveMatches, teams, onSelectMatch) {
    const bar = document.getElementById('liveMatchesBar');
    if (!bar) return;

    const list = Array.isArray(liveMatches) ? liveMatches : [];
    if (list.length <= 1) {
        bar.classList.remove('is-visible');
        bar.innerHTML = '';
        return;
    }

    const teamMap = new Map((teams || []).map((t) => [String(t.id), t.name || 'Команда']));
    const activeId = getActiveMatchId();

    bar.classList.add('is-visible');
    bar.innerHTML = list.map((m, idx) => {
        const mid = String(m.id);
        const tA = teamMap.get(String(m.team_a_id)) || 'Команда А';
        const tB = teamMap.get(String(m.team_b_id)) || 'Команда Б';
        const setNum = m.set_number || (idx + 1);
        const isActive = mid === String(activeId);
        return `<button type="button" class="live-match-tab ${isActive ? 'is-active' : ''}" data-match-id="${escapeHtml(mid)}">Партия ${escapeHtml(setNum)}: ${escapeHtml(tA)} — ${escapeHtml(tB)}</button>`;
    }).join('');

    bar.querySelectorAll('.live-match-tab').forEach((btn) => {
        btn.addEventListener('click', () => {
            const targetId = btn.getAttribute('data-match-id');
            if (targetId && targetId !== getActiveMatchId()) {
                onSelectMatch(targetId);
            }
        });
    });
}

async function loadAndSyncMatchLifecycle(gameId, preferredMatchId = null) {
    if (!gameId) return null;

    const qParts = [];
    if (preferredMatchId) qParts.push(`match_id=${encodeURIComponent(preferredMatchId)}`);
    if (window.ALLOW_CLOSED_EDIT) qParts.push('allow_closed_edit=true');
    const stateQuery = qParts.length ? `?${qParts.join('&')}` : '';
    const stateData = await apiFetch(`/api/match/${encodeURIComponent(gameId)}/state${stateQuery}`);

    const chatId = stateData?.game?.chat_id ?? stateData?.chat_id ?? null;
    const scoreboardMode = await resolveGameScoreboardMode(gameId, chatId);

    const allowClosed = window.ALLOW_CLOSED_EDIT ? '?allow_closed_edit=true' : '';
    const ensured = await apiFetch(`/api/match/${encodeURIComponent(gameId)}/ensure-live${allowClosed}`, {
        method: 'POST',
        body: JSON.stringify({ show_score_on_screen: scoreboardMode.enabled }),
    });

    const isEditingClosed = Boolean(
        stateData?.is_editing_closed ??
        stateData?.game?.is_editing_closed ??
        ensured?.is_editing_closed ??
        false
    );
    if (isEditingClosed && !window.ALLOW_CLOSED_EDIT) {
        window.ALLOW_CLOSED_EDIT = true;
        syncLinks(gameId, Boolean(window.HAS_STARTAPP));
    }

    if (window.ALLOW_CLOSED_EDIT || isEditingClosed) {
        setClosedEditBanner(
            'Режим правки закрытого дня: после изменений завершите правку в Настройках для пересчёта TrueSkill'
        );
    } else {
        setClosedEditBanner('');
    }

    const liveMatches = Array.isArray(stateData?.live_matches) && stateData.live_matches.length > 0
        ? stateData.live_matches
        : (Array.isArray(ensured?.live_matches) ? ensured.live_matches : []);

    let selectedMatch = null;
    if (preferredMatchId) {
        selectedMatch = liveMatches.find((m) => String(m.id) === String(preferredMatchId)) || null;
    }
    if (!selectedMatch && getActiveMatchId()) {
        selectedMatch = liveMatches.find((m) => String(m.id) === String(getActiveMatchId())) || null;
    }
    if (!selectedMatch) {
        selectedMatch = ensured?.match || liveMatches[liveMatches.length - 1] || null;
    }

    setActiveMatchId(selectedMatch ? selectedMatch.id : null);
    applyScoreboardMode(selectedMatch, scoreboardMode);
    renderLiveMatchesBar(liveMatches, stateData?.teams || [], async (nextMatchId) => {
        setActiveMatchId(nextMatchId);
        await loadAndSyncMatchLifecycle(gameId, nextMatchId);
        await initMatchView(gameId, nextMatchId);
        syncTeamTitlesFromSelectors();
    });

    return selectedMatch;
}

function syncLinks(gameId, hasStartapp) {
    const qs = gameId ? `?game_id=${encodeURIComponent(gameId)}` : '';
    const backBtn = document.getElementById('matchBackBtn');
    if (backBtn) {
        const showBack = !hasStartapp;
        backBtn.classList.toggle('is-visible', showBack);
        if (showBack) {
            backBtn.onclick = () => {
                window.location.href = `menu.html${qs}`;
            };
        }
    }

    const lineupsBtn = document.getElementById('openLineupsBtn');
    const spacer = document.getElementById('matchHeaderSpacer');
    if (lineupsBtn) {
        if (gameId) {
            const editFlag = window.ALLOW_CLOSED_EDIT ? '&allow_closed_edit=1' : '';
            lineupsBtn.href = `lineups.html${qs}${hasStartapp ? '&from=group' : ''}${editFlag}`;
            lineupsBtn.classList.add('is-visible');
            spacer?.classList.remove('is-visible');
        } else {
            lineupsBtn.classList.remove('is-visible');
            spacer?.classList.toggle('is-visible', !hasStartapp);
        }
    }
}

function syncTeamTitlesFromSelectors() {
    const leftSel = document.getElementById('selectTeamLeft');
    const rightSel = document.getElementById('selectTeamRight');
    const leftLabel = document.getElementById('teamLeftLabel');
    const rightLabel = document.getElementById('teamRightLabel');

    if (leftSel && leftSel.selectedOptions[0] && leftLabel) {
        leftLabel.textContent = leftSel.selectedOptions[0].textContent;
    }
    if (rightSel && rightSel.selectedOptions[0] && rightLabel) {
        rightLabel.textContent = rightSel.selectedOptions[0].textContent;
    }
}

async function activateGameMatch(gameId, hasStartapp) {
    window.CURRENT_GAME_ID = gameId;
    setActiveMatchId(null);
    setClosedEditBanner('');
    syncLinks(gameId, hasStartapp);
    document.getElementById('gameSelectorContainer')?.classList.remove('is-open');
    document.getElementById('matchMainWrapper')?.classList.add('is-open');

    const activeMatch = await loadAndSyncMatchLifecycle(gameId);
    if (!controlsInitialized) {
        controlsInitialized = true;
        initMatchControls({
            getMatchId: () => getActiveMatchId(),
            onMatchFinished: async (nextMatch) => {
                const activeGameId = window.CURRENT_GAME_ID || gameId;
                const nextId = nextMatch?.id || null;
                setActiveMatchId(nextId);
                await loadAndSyncMatchLifecycle(activeGameId, nextId);
                await initMatchView(activeGameId, nextId);
                syncTeamTitlesFromSelectors();
            },
        });
    }
    await initMatchView(gameId, activeMatch?.id || null);
    syncTeamTitlesFromSelectors();
}

async function populateGameSelector() {
    const selectorContainer = document.getElementById('gameSelectorContainer');
    const sel = document.getElementById('gameSelect');
    selectorContainer?.classList.add('is-open');
    if (!sel) return;

    try {
        const res = await apiFetch('/api/signups/my-games');
        const games = Array.isArray(res) ? res : (Array.isArray(res?.games) ? res.games : []);
        if (games.length > 0) {
            sel.innerHTML = '<option value="">-- Выберите игру --</option>' + games.map((item) => {
                const g = item.game || item;
                const id = g.id || g.game_id;
                const dateStr = g.date || 'Уточняется';
                const rawStartTime = g.start_time ?? g.time_start ?? '';
                const timeStr = rawStartTime ? ` ${rawStartTime}` : '';
                const locStr = g.venue_name || g.venue?.name || g.loc_name || g.title || `Игра #${id}`;
                return `<option value="${escapeHtml(id)}">${escapeHtml(`${dateStr}${timeStr} — ${locStr}`)}</option>`;
            }).join('');
        } else {
            sel.innerHTML = '<option value="">Нет доступных игр</option>';
        }
    } catch (err) {
        console.warn('Failed to load games for selector:', err);
        sel.innerHTML = '<option value="">Ошибка загрузки списка игр</option>';
    }

    if (!gameSelectBound) {
        gameSelectBound = true;
        sel.addEventListener('change', async (e) => {
            const selectedId = String(e.target.value || '').trim();
            if (!selectedId) return;
            const nextUrl = new URL(window.location.href);
            nextUrl.searchParams.set('game_id', selectedId);
            window.history.replaceState({}, '', nextUrl.toString());
            await activateGameMatch(selectedId, Boolean(window.HAS_STARTAPP));
        });
    }
}

async function init() {
    try {
        tg?.ready?.();
        tg?.expand?.();

        const params = new URLSearchParams(window.location.search);
        window.ALLOW_CLOSED_EDIT = ['1', 'true', 'yes'].includes(
            String(params.get('allow_closed_edit') || '').toLowerCase()
        );

        const startParam = String(readStartParam() || '').trim();
        const hasStartapp = Boolean(
            (startParam && startParam.startsWith(GAME_PREFIX)) ||
            params.has('startapp') ||
            params.has('tgWebAppStartParam')
        );
        window.HAS_STARTAPP = hasStartapp;

        let gameId = String(params.get('game_id') || params.get('gameId') || '').trim();
        if (!gameId && startParam && startParam.startsWith(GAME_PREFIX)) {
            gameId = startParam.slice(GAME_PREFIX.length).trim();
        }

        syncLinks(gameId, hasStartapp);

        document.getElementById('selectTeamLeft')?.addEventListener('change', syncTeamTitlesFromSelectors);
        document.getElementById('selectTeamRight')?.addEventListener('change', syncTeamTitlesFromSelectors);

        if (!gameId) {
            await populateGameSelector();
            return;
        }

        await activateGameMatch(gameId, hasStartapp);
    } catch (err) {
        console.error(err);
    }
}

if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', init);
} else {
    init();
}