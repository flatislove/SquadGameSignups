let isFetching = false;
        let currentMatchId = null;
        let currentShowOnScreen = true;
        let canControlScreen = false;

        function escapeHtml(val) {
            return String(val ?? '')
                .replace(/&/g, '&amp;')
                .replace(/</g, '&lt;')
                .replace(/>/g, '&gt;')
                .replace(/"/g, '&quot;')
                .replace(/'/g, '&#39;');
        }

        function getInitDataHeader() {
            const tgData = window.Telegram?.WebApp?.initData || '';
            return tgData ? { 'X-Telegram-Init-Data': tgData } : {};
        }

        function resolveGameId() {
            const params = new URLSearchParams(window.location.search);
            if (params.get('game_id')) return params.get('game_id').trim();
            const parts = window.location.pathname.split('/').filter(Boolean);
            const idx = parts.indexOf('live');
            return idx >= 0 && parts[idx + 1] ? decodeURIComponent(parts[idx + 1]).trim() : '';
        }

        function syncPngLink(gameId) {
            const link = document.getElementById('pngReportLink');
            if (!link) return;
            if (!gameId) {
                link.href = '#';
                return;
            }
            link.href = `/api/reports/day/${encodeURIComponent(gameId)}/image.png`;
        }

        function trendBadge(trend) {
            if (trend === 'up') return '<span class="trend-up">▲</span>';
            if (trend === 'down') return '<span class="trend-down">▼</span>';
            return '<span class="trend-flat">•</span>';
        }

        function formatDiff(val) {
            const n = Number(val || 0);
            return n > 0 ? `+${n}` : String(n);
        }

        function syncScreenButton() {
            const btn = document.getElementById('toggleScreenBtn');
            if (!btn) return;
            if (!canControlScreen || !currentMatchId) {
                btn.style.display = 'none';
                return;
            }
            btn.style.display = 'inline-flex';
            btn.textContent = currentShowOnScreen ? '📺 Табло: вкл' : '📺 Табло: выкл';
        }

        function renderScoreboard(sbData) {
            const card = document.getElementById('scoreboardCard');
            if (!card) return;
            if (!sbData || !sbData.match_id) {
                currentMatchId = null;
                syncScreenButton();
                card.style.display = 'none';
                return;
            }

            currentMatchId = String(sbData.match_id);
            currentShowOnScreen = Boolean(sbData.show_score_on_screen);
            card.style.display = 'block';

            const setNum = Number(sbData.set_number || 1);
            const statusUpper = String(sbData.match_status || 'live').toUpperCase();
            document.getElementById('sbSetLabel').textContent = `Партия ${setNum} · ${statusUpper}`;

            const badge = document.getElementById('sbScreenBadge');
            if (badge) {
                badge.textContent = currentShowOnScreen ? '📺 Вывод на табло активен' : '📺 Скрыто с табло';
                badge.className = currentShowOnScreen ? 'scoreboard-badge' : 'scoreboard-badge is-off';
            }

            document.getElementById('sbTeamAName').textContent = sbData.team_a?.name || 'Команда А';
            document.getElementById('sbTeamAScore').textContent = String(sbData.team_a?.score ?? 0);
            document.getElementById('sbTeamBName').textContent = sbData.team_b?.name || 'Команда Б';
            document.getElementById('sbTeamBScore').textContent = String(sbData.team_b?.score ?? 0);

            syncScreenButton();
        }

        async function checkScreenControlPermission(chatId) {
            const headers = getInitDataHeader();
            if (!headers['X-Telegram-Init-Data']) {
                canControlScreen = false;
                syncScreenButton();
                return;
            }
            try {
                const res = await fetch('/api/me/context', { headers, cache: 'no-store' });
                if (!res.ok) return;
                const ctx = await res.json();
                if (ctx?.is_superuser) {
                    canControlScreen = true;
                    syncScreenButton();
                    return;
                }
                const chats = Array.isArray(ctx?.chats) ? ctx.chats : [];
                const matched = chats.find((c) => chatId != null && String(c.chat_id) === String(chatId));
                canControlScreen = Boolean(matched?.is_stats || matched?.is_admin || matched?.is_owner);
                syncScreenButton();
            } catch (_) {}
        }

        async function toggleScoreboardScreen() {
            if (!currentMatchId || !canControlScreen) return;
            const btn = document.getElementById('toggleScreenBtn');
            const nextState = !currentShowOnScreen;
            if (btn) btn.disabled = true;
            try {
                const res = await fetch(`/api/match/matches/${encodeURIComponent(currentMatchId)}/screen`, {
                    method: 'PATCH',
                    headers: {
                        'Content-Type': 'application/json',
                        ...getInitDataHeader(),
                    },
                    body: JSON.stringify({ show_score_on_screen: nextState }),
                });
                if (res.ok) {
                    currentShowOnScreen = nextState;
                    syncScreenButton();
                    await poll();
                }
            } catch (_) {
            } finally {
                if (btn) btn.disabled = false;
            }
        }

        function renderReport(data) {
            if (!data || typeof data !== 'object') return;

            if (data.header_title) {
                const lines = String(data.header_title).split('|').map(s => s.trim());
                document.getElementById('brandTitle').innerHTML = lines.length > 1
                    ? `${escapeHtml(lines[0])} |<br>${escapeHtml(lines.slice(1).join(' | '))}`
                    : escapeHtml(lines[0]);
            }
            if (data.date) {
                document.getElementById('gameDate').textContent = data.date;
            }

            const stats = Array.isArray(data.statistics) ? data.statistics : [];
            document.getElementById('statsBody').innerHTML = stats.length
                ? stats.map(r => `
                    <tr>
                        <td>${escapeHtml(r.name)}</td>
                        <td>${escapeHtml(r.attack_plus ?? 0)} /${escapeHtml(r.attack_minus ?? 0)}</td>
                        <td>${escapeHtml(r.tip_plus ?? 0)} /${escapeHtml(r.tip_minus ?? 0)}</td>
                        <td>${escapeHtml(r.serve_plus ?? 0)} /${escapeHtml(r.serve_minus ?? 0)}</td>
                        <td>${trendBadge(r.trend)}</td>
                    </tr>
                `).join('')
                : '<tr><td colspan="5" class="empty-cell">Нет данных по статистике</td></tr>';

            const standings = Array.isArray(data.standings) ? data.standings : [];
            document.getElementById('standingsBody').innerHTML = standings.length
                ? standings.map(s => {
                    const teamLabel = s.team_name ?? s.name ?? 'Команда';
                    const diffVal = s.diff ?? s.goal_diff ?? 0;
                    return `
                        <tr>
                            <td>${escapeHtml(teamLabel)}</td>
                            <td>${escapeHtml(s.played ?? 0)}</td>
                            <td>${escapeHtml(s.wins ?? 0)}/${escapeHtml(s.losses ?? 0)}</td>
                            <td>${escapeHtml(s.attack_plus ?? 0)} /${escapeHtml(s.attack_minus ?? 0)}</td>
                            <td>${escapeHtml(s.tip_plus ?? 0)} /${escapeHtml(s.tip_minus ?? 0)}</td>
                            <td>${escapeHtml(s.serve_plus ?? 0)} /${escapeHtml(s.serve_minus ?? 0)}</td>
                            <td>${escapeHtml(formatDiff(diffVal))}</td>
                            <td>${escapeHtml(s.points ?? 0)}</td>
                        </tr>
                    `;
                }).join('')
                : '<tr><td colspan="8" class="empty-cell">Нет турнирной таблицы</td></tr>';

            const teams = Array.isArray(data.teams) ? data.teams : [];
            document.getElementById('teamsGrid').innerHTML = teams.length
                ? teams.map(t => {
                    const tName = t.team_name ?? t.name ?? 'Команда';
                    const players = Array.isArray(t.players) ? t.players : [];
                    return `
                        <div class="team-card">
                            <div class="team-card-title">${escapeHtml(tName)}</div>
                            ${players.length
                                ? players.map(p => `<div class="team-player">${escapeHtml(p)}</div>`).join('')
                                : '<div class="team-player" style="color:var(--muted)">—</div>'}
                        </div>
                    `;
                }).join('')
                : '<div class="team-card"><div class="team-card-title">Команды</div><div class="team-player" style="color:var(--muted)">Составы не заданы</div></div>';
        }

        async function poll() {
            const gameId = resolveGameId();
            syncPngLink(gameId);
            if (!gameId || isFetching) return;

            isFetching = true;
            try {
                const [reportRes, sbRes] = await Promise.all([
                    fetch(`/api/reports/day/${encodeURIComponent(gameId)}/live`, { cache: 'no-store' }),
                    fetch(`/api/scoreboard/state?game_id=${encodeURIComponent(gameId)}`, { cache: 'no-store' }),
                ]);
                if (reportRes.ok) {
                    const data = await reportRes.json();
                    renderReport(data);
                }
                if (sbRes.ok) {
                    const sbData = await sbRes.json();
                    renderScoreboard(sbData);
                    if (sbData?.game_id) {
                        checkScreenControlPermission(null);
                    }
                }
            } catch (_) {
            } finally {
                isFetching = false;
            }
        }

        document.getElementById('toggleScreenBtn')?.addEventListener('click', toggleScoreboardScreen);
        poll();
        setInterval(poll, 4000);