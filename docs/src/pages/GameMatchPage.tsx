import React, { useEffect, useMemo, useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { SubScreen } from '../components/SubScreen';
import {
  createSubstitution,
  deleteGameActionLog,
  fetchMatchWorkspace,
  recordGameAction,
  saveGameRosters,
  saveMatchResult,
  type MatchWorkspaceResponse,
  type SignedUpPlayerItem,
} from '../features/match-tracker/match-tracker.api';

interface GameMatchPageProps {
  gameId: string;
  apiBaseUrl?: string;
  onBack: () => void;
}

export const GameMatchPage: React.FC<GameMatchPageProps> = ({
  gameId,
  apiBaseUrl,
  onBack,
}) => {
  const queryClient = useQueryClient();
  const workspaceKey = ['match-workspace', gameId, apiBaseUrl];

  const workspaceQuery = useQuery<MatchWorkspaceResponse, Error>({
    queryKey: workspaceKey,
    queryFn: () => fetchMatchWorkspace(gameId, { apiBaseUrl }),
  });

  const ws = workspaceQuery.data;

  // Левая и правая выбранные команды (ID из game_teams)
  const [leftTeamId, setLeftTeamId] = useState<string>('');
  const [rightTeamId, setRightTeamId] = useState<string>('');

  // Редактируемые названия команд и списки игроков по командам
  const [teamNames, setTeamNames] = useState<Record<string, string>>({});
  const [rostersByTeam, setRostersByTeam] = useState<Record<string, string[]>>({});
  const [isRostersOpen, setIsRostersOpen] = useState(false);

  // Выбор игрока для показа доступных активностей группы
  const [selectedPlayer, setSelectedPlayer] = useState<SignedUpPlayerItem | null>(null);
  const [selectedPlayerTeamId, setSelectedPlayerTeamId] = useState<string | undefined>(undefined);
  const [incrementScoreOnAction, setIncrementScoreOnAction] = useState(true);

  // Замена: выбираем команду и заменяемого игрока на площадке + выходящего со скамейки/записанных
  const [swapState, setSwapState] = useState<{
    teamId: string;
    outgoingPlayerId?: string;
    incomingPlayerId?: string;
  } | null>(null);

  // Запись результата матча между командами
  const [setNumber, setSetNumber] = useState(1);
  const [scoreA, setScoreA] = useState(0);
  const [scoreB, setScoreB] = useState(0);

  useEffect(() => {
    if (!ws) return;

    const namesMap: Record<string, string> = {};
    const rostersMap: Record<string, string[]> = {};
    for (const t of ws.teams) {
      namesMap[t.id] = t.name;
      rostersMap[t.id] = [...t.player_ids];
    }
    setTeamNames(namesMap);
    setRostersByTeam(rostersMap);

    if (ws.teams.length > 0 && !leftTeamId) {
      setLeftTeamId(ws.teams[0].id);
    }
    if (ws.teams.length > 1 && !rightTeamId) {
      setRightTeamId(ws.teams[1].id);
    }

    const activeMatch = ws.matches[ws.matches.length - 1];
    if (activeMatch) {
      setSetNumber(activeMatch.set_number);
      setScoreA(activeMatch.team_a_score);
      setScoreB(activeMatch.team_b_score);
    }
  }, [ws, leftTeamId, rightTeamId]);

  const signupsByPlayerId = useMemo(() => {
    const map = new Map<string, SignedUpPlayerItem>();
    for (const s of ws?.signups ?? []) {
      map.set(s.player_id, s);
    }
    return map;
  }, [ws?.signups]);

  const leftPlayers = useMemo(
    () =>
      (rostersByTeam[leftTeamId] ?? [])
        .map((pid) => signupsByPlayerId.get(pid))
        .filter((p): p is SignedUpPlayerItem => Boolean(p)),
    [rostersByTeam, leftTeamId, signupsByPlayerId],
  );

  const rightPlayers = useMemo(
    () =>
      (rostersByTeam[rightTeamId] ?? [])
        .map((pid) => signupsByPlayerId.get(pid))
        .filter((p): p is SignedUpPlayerItem => Boolean(p)),
    [rostersByTeam, rightTeamId, signupsByPlayerId],
  );

  const rostersMutation = useMutation({
    mutationFn: async () => {
      if (!ws) return;
      const payloadTeams = ws.teams.map((t) => ({
        id: t.id,
        name: (teamNames[t.id] ?? t.name).trim() || t.name,
        player_ids: rostersByTeam[t.id] ?? [],
      }));
      return saveGameRosters(gameId, payloadTeams, { apiBaseUrl });
    },
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: workspaceKey });
    },
  });

  const actionMutation = useMutation({
    mutationFn: async (actionId: string) => {
      const currentMatch = ws?.matches[ws.matches.length - 1];
      return recordGameAction(
        gameId,
        {
          match_id: currentMatch?.id,
          action_id: actionId,
          player_id: selectedPlayer?.player_id,
          increment_score_team_id: incrementScoreOnAction ? selectedPlayerTeamId : undefined,
        },
        { apiBaseUrl },
      );
    },
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: workspaceKey });
    },
  });

  const undoMutation = useMutation({
    mutationFn: async (actionLogId: string) => {
      return deleteGameActionLog(gameId, actionLogId, { apiBaseUrl });
    },
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: workspaceKey });
    },
  });

  const subMutation = useMutation({
    mutationFn: async () => {
      if (!swapState?.outgoingPlayerId || !swapState?.incomingPlayerId) return;
      const currentMatch = ws?.matches[ws.matches.length - 1];
      if (!currentMatch) {
        throw new Error('Сначала создайте или начните матч между командами');
      }
      return createSubstitution(
        gameId,
        {
          match_id: currentMatch.id,
          team_id: swapState.teamId,
          set_number: setNumber,
          outgoing_player_id: swapState.outgoingPlayerId,
          incoming_player_id: swapState.incomingPlayerId,
        },
        { apiBaseUrl },
      );
    },
    onSuccess: () => {
      if (swapState?.outgoingPlayerId && swapState?.incomingPlayerId) {
        setRostersByTeam((prev) => {
          const currentList = prev[swapState.teamId] ?? [];
          const nextList = currentList.map((id) =>
            id === swapState.outgoingPlayerId ? swapState.incomingPlayerId! : id,
          );
          return { ...prev, [swapState.teamId]: nextList };
        });
      }
      setSwapState(null);
      queryClient.invalidateQueries({ queryKey: workspaceKey });
    },
  });

  const matchResultMutation = useMutation({
    mutationFn: async (status: 'live' | 'finished') => {
      if (!leftTeamId || !rightTeamId || leftTeamId === rightTeamId) {
        throw new Error('Выберите две разные команды для матча');
      }
      const currentMatch = ws?.matches[ws.matches.length - 1];
      return saveMatchResult(
        gameId,
        {
          match_id: currentMatch?.id,
          team_a_id: leftTeamId,
          team_b_id: rightTeamId,
          match_order: (ws?.matches.length ?? 0) + 1,
          set_number: setNumber,
          team_a_score: scoreA,
          team_b_score: scoreB,
          match_status: status,
        },
        { apiBaseUrl },
      );
    },
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: workspaceKey });
    },
  });

  const togglePlayerInTeam = (teamId: string, playerId: string) => {
    setRostersByTeam((prev) => {
      const next: Record<string, string[]> = {};
      for (const [tid, list] of Object.entries(prev)) {
        next[tid] = list.filter((id) => id !== playerId);
      }
      const targetList = prev[teamId] ?? [];
      if (!targetList.includes(playerId)) {
        next[teamId] = [...(next[teamId] ?? []), playerId];
      }
      return next;
    });
  };

  const renderSide = (
    side: 'left' | 'right',
    teamId: string,
    onChangeTeam: (id: string) => void,
    players: SignedUpPlayerItem[],
  ) => {
    const isSwapMode = swapState?.teamId === teamId;

    return (
      <div className="d-flex flex-column gap-2">
        <button
          type="button"
          className={`btn w-100 py-2 fw-medium ${
            isSwapMode ? 'btn-warning text-dark' : 'btn-outline-secondary text-light'
          }`}
          onClick={() =>
            setSwapState((prev) =>
              prev?.teamId === teamId ? null : { teamId },
            )
          }
        >
          ⇄ {isSwapMode ? 'Отмена замены' : 'Замена'}
        </button>

        <select
          className="form-select bg-dark text-light border-secondary-subtle"
          value={teamId}
          onChange={(e) => onChangeTeam(e.target.value)}
        >
          {(ws?.teams ?? []).map((t) => (
            <option key={t.id} value={t.id}>
              {teamNames[t.id] ?? t.name}
            </option>
          ))}
        </select>

        {players.map((p) => {
          const isSelectedPlayer = selectedPlayer?.player_id === p.player_id;
          const isOutgoing = swapState?.outgoingPlayerId === p.player_id;

          return (
            <button
              key={p.player_id}
              type="button"
              onClick={() => {
                if (isSwapMode) {
                  setSwapState((prev) => ({
                    teamId,
                    outgoingPlayerId: p.player_id,
                    incomingPlayerId: prev?.incomingPlayerId,
                  }));
                  return;
                }
                setSelectedPlayer(p);
                setSelectedPlayerTeamId(teamId);
              }}
              className={`btn w-100 py-2 px-2 text-center border ${
                isOutgoing
                  ? 'btn-warning text-dark'
                  : isSelectedPlayer
                    ? 'btn-success text-light'
                    : side === 'left'
                      ? 'btn-primary bg-opacity-75 text-light border-primary-subtle'
                      : 'btn-info bg-opacity-25 text-light border-info-subtle'
              }`}
            >
              <div className="fw-semibold lh-sm">{p.name}</div>
              {p.telegram_username && (
                <div className="small opacity-75 lh-sm mt-1">
                  @{p.telegram_username.replace(/^@+/, '')}
                </div>
              )}
            </button>
          );
        })}
      </div>
    );
  };

  const lastLog = ws?.action_logs?.[0] ?? null;

  return (
    <SubScreen title={ws?.title || 'Матч'} onBack={onBack}>
      <div data-bs-theme="dark" className="text-light d-flex flex-column gap-2 pb-4">
        {workspaceQuery.isLoading && (
          <div className="small text-body-secondary py-2">Загрузка данных игры...</div>
        )}

        {/* Табло, если включена настройка use_scoreboard */}
        {ws?.scoreboard.enabled && (
          <div className="card bg-dark border-info">
            <div className="card-body py-2 px-3 d-flex justify-content-between align-items-center small">
              <span className="text-info fw-semibold">
                Табло: {ws.scoreboard.name || 'Активно'}
              </span>
              <span className="badge text-bg-info text-dark">
                v{ws.scoreboard.version}
              </span>
            </div>
          </div>
        )}

        {/* Кнопка Составы выше кнопок замен */}
        <button
          type="button"
          className="btn btn-outline-info w-100 py-2 fw-semibold"
          onClick={() => setIsRostersOpen((v) => !v)}
        >
          Составы
        </button>

        {/* Панель переименования команд и деления записавшихся игроков */}
        {isRostersOpen && ws && (
          <div className="card bg-body-tertiary border-info-subtle">
            <div className="card-body p-3 d-flex flex-column gap-3">
              <div className="d-flex justify-content-between align-items-center">
                <h2 className="h6 m-0 text-info">Команды и составы</h2>
                <button
                  type="button"
                  className="btn btn-sm btn-info text-dark fw-semibold"
                  disabled={rostersMutation.isPending}
                  onClick={() => rostersMutation.mutate()}
                >
                  {rostersMutation.isPending ? 'Сохранение...' : 'Сохранить составы'}
                </button>
              </div>

              <div className="row g-2">
                {ws.teams.map((t) => (
                  <div key={t.id} className="col-4">
                    <input
                      type="text"
                      className="form-control form-control-sm bg-dark text-light border-secondary-subtle"
                      value={teamNames[t.id] ?? t.name}
                      onChange={(e) =>
                        setTeamNames((prev) => ({ ...prev, [t.id]: e.target.value }))
                      }
                    />
                  </div>
                ))}
              </div>

              <div className="small text-body-secondary">
                Записавшиеся на игру ({ws.signups.length}):
              </div>

              <div className="d-grid gap-2" style={{ maxHeight: '260px', overflowY: 'auto' }}>
                {ws.signups.map((s) => (
                  <div
                    key={s.signup_id}
                    className="d-flex align-items-center justify-content-between gap-2 border-bottom border-secondary-subtle pb-1"
                  >
                    <div className="small text-truncate">
                      {s.name}{' '}
                      <span className="text-body-secondary">({s.signup_status})</span>
                    </div>
                    <div className="btn-group btn-group-sm">
                      {ws.teams.map((t) => {
                        const inTeam = (rostersByTeam[t.id] ?? []).includes(s.player_id);
                        return (
                          <button
                            key={t.id}
                            type="button"
                            className={`btn ${
                              inTeam ? 'btn-info text-dark fw-semibold' : 'btn-outline-secondary text-light'
                            }`}
                            onClick={() => togglePlayerInTeam(t.id, s.player_id)}
                          >
                            {teamNames[t.id] ?? t.name}
                          </button>
                        );
                      })}
                    </div>
                  </div>
                ))}
              </div>
            </div>
          </div>
        )}

        {/* Панель замены игрока */}
        {swapState && ws && (
          <div className="card bg-body-tertiary border-warning">
            <div className="card-body p-2 d-flex flex-column gap-2 small">
              <div className="fw-semibold text-warning">
                Замена в команде {teamNames[swapState.teamId] ?? swapState.teamId}
              </div>
              <div>
                Уходит с площадки:{' '}
                <strong>
                  {swapState.outgoingPlayerId
                    ? signupsByPlayerId.get(swapState.outgoingPlayerId)?.name
                    : 'нажмите на игрока в списке команды'}
                </strong>
              </div>
              <select
                className="form-select form-select-sm bg-dark text-light border-secondary-subtle"
                value={swapState.incomingPlayerId ?? ''}
                onChange={(e) =>
                  setSwapState((prev) =>
                    prev ? { ...prev, incomingPlayerId: e.target.value } : null,
                  )
                }
              >
                <option value="">Выберите входящего игрока...</option>
                {ws.signups.map((s) => (
                  <option key={s.player_id} value={s.player_id}>
                    {s.name}
                  </option>
                ))}
              </select>
              <button
                type="button"
                className="btn btn-sm btn-warning text-dark fw-semibold"
                disabled={
                  !swapState.outgoingPlayerId ||
                  !swapState.incomingPlayerId ||
                  subMutation.isPending
                }
                onClick={() => subMutation.mutate()}
              >
                Подтвердить замену
              </button>
            </div>
          </div>
        )}

        {/* Левая и правая команды */}
        <div className="row g-2">
          <div className="col-6">
            {renderSide('left', leftTeamId, setLeftTeamId, leftPlayers)}
          </div>
          <div className="col-6">
            {renderSide('right', rightTeamId, setRightTeamId, rightPlayers)}
          </div>
        </div>

        {/* Доступные активности группы после нажатия на игрока */}
        {selectedPlayer && ws && (
          <div className="card bg-body-tertiary border-success">
            <div className="card-body p-2 d-flex flex-column gap-2">
              <div className="d-flex justify-content-between align-items-center small">
                <span>
                  Игрок: <strong>{selectedPlayer.name}</strong>
                </span>
                <button
                  type="button"
                  className="btn-close btn-close-white"
                  onClick={() => setSelectedPlayer(null)}
                />
              </div>

              <div className="form-check small">
                <input
                  id="incScoreCheck"
                  type="checkbox"
                  className="form-check-input"
                  checked={incrementScoreOnAction}
                  onChange={(e) => setIncrementScoreOnAction(e.target.checked)}
                />
                <label htmlFor="incScoreCheck" className="form-check-label">
                  Добавлять +1 к счёту команды
                </label>
              </div>

              <div className="d-flex flex-wrap gap-1">
                {ws.actions.map((act) => (
                  <button
                    key={act.id}
                    type="button"
                    className="btn btn-sm btn-outline-success text-light"
                    disabled={actionMutation.isPending}
                    onClick={() => actionMutation.mutate(act.id)}
                  >
                    {act.title} ({act.points > 0 ? `+${act.points}` : act.points})
                  </button>
                ))}
              </div>
            </div>
          </div>
        )}

        {/* Результат матча между командами */}
        <div className="card bg-body-tertiary border-secondary-subtle">
          <div className="card-body p-2 d-flex flex-column gap-2 small">
            <div className="fw-semibold">Результат матча</div>
            <div className="row g-2 align-items-center">
              <div className="col-4">
                <label className="form-label mb-1">Сет</label>
                <input
                  type="number"
                  min={1}
                  className="form-control form-control-sm bg-dark text-light"
                  value={setNumber}
                  onChange={(e) => setSetNumber(Math.max(1, Number(e.target.value) || 1))}
                />
              </div>
              <div className="col-4">
                <label className="form-label mb-1">
                  {teamNames[leftTeamId] ?? 'K1'}
                </label>
                <input
                  type="number"
                  min={0}
                  className="form-control form-control-sm bg-dark text-light"
                  value={scoreA}
                  onChange={(e) => setScoreA(Math.max(0, Number(e.target.value) || 0))}
                />
              </div>
              <div className="col-4">
                <label className="form-label mb-1">
                  {teamNames[rightTeamId] ?? 'K2'}
                </label>
                <input
                  type="number"
                  min={0}
                  className="form-control form-control-sm bg-dark text-light"
                  value={scoreB}
                  onChange={(e) => setScoreB(Math.max(0, Number(e.target.value) || 0))}
                />
              </div>
            </div>
            <button
              type="button"
              className="btn btn-sm btn-outline-info"
              disabled={matchResultMutation.isPending}
              onClick={() => matchResultMutation.mutate('live')}
            >
              Сохранить счёт сета/матча
            </button>
          </div>
        </div>

        {/* Лог действий */}
        <div className="card bg-body-tertiary border-secondary-subtle">
          <div className="card-body p-2 small">
            <div className="fw-semibold mb-1">Лог активностей ({ws?.action_logs.length ?? 0})</div>
            <div className="d-grid gap-1" style={{ maxHeight: '140px', overflowY: 'auto' }}>
              {(ws?.action_logs ?? []).map((item) => (
                <div key={item.id} className="text-body-secondary">
                  {item.player_name ? `${item.player_name}: ` : ''}
                  <strong className="text-light">{item.action_title}</strong> ({item.points})
                </div>
              ))}
            </div>
          </div>
        </div>

        {/* Отменить действие */}
        <button
          type="button"
          className="btn btn-outline-secondary text-light w-100 py-2 fw-semibold"
          disabled={!lastLog || undoMutation.isPending}
          onClick={() => lastLog && undoMutation.mutate(lastLog.id)}
        >
          ↩ ОТМЕНИТЬ ДЕЙСТВИЕ
        </button>

        {/* Сброс и Завершить */}
        <div className="row g-2">
          <div className="col-5">
            <button
              type="button"
              className="btn btn-dark border-secondary-subtle text-light w-100 py-2 fw-semibold"
              onClick={() => {
                setScoreA(0);
                setScoreB(0);
                setSelectedPlayer(null);
                setSwapState(null);
              }}
            >
              СБРОС
            </button>
          </div>
          <div className="col-7">
            <button
              type="button"
              className="btn btn-success w-100 py-2 fw-semibold"
              disabled={matchResultMutation.isPending}
              onClick={() => {
                matchResultMutation.mutate('finished', {
                  onSuccess: () => onBack(),
                });
              }}
            >
              ЗАВЕРШИТЬ
            </button>
          </div>
        </div>
      </div>
    </SubScreen>
  );
};