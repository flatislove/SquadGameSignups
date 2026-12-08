import React, { useEffect, useState } from "react";

export interface SignupPlayer {
  id: string;
  name: string;
  username?: string | null;
}

export interface LineupTeam {
  id: string;
  name: string;
  playerIds: string[];
}

export interface GameLineupsPageProps {
  gameId: string;
  communityId: string;
  apiBaseUrl?: string;
  onBack: () => void;
}

export const GameLineupsPage: React.FC<GameLineupsPageProps> = ({
  gameId,
  communityId,
  apiBaseUrl = "",
  onBack,
}) => {
  const [signedUpPlayers, setSignedUpPlayers] = useState<SignupPlayer[]>([]);
  const [teams, setTeams] = useState<LineupTeam[]>([
    { id: "team-1", name: "K1", playerIds: [] },
    { id: "team-2", name: "K2", playerIds: [] },
  ]);
  const [newTeamName, setNewTeamName] = useState<string>("");

  // Попап множественного выбора игроков для конкретной команды
  const [pickerTeamId, setPickerTeamId] = useState<string | null>(null);
  const [selectedIds, setSelectedIds] = useState<string[]>([]);

  useEffect(() => {
    let cancelled = false;
    const loadSignups = async () => {
      try {
        const base = apiBaseUrl.replace(/\/+$/, "");
        const res = await fetch(`${base}/games/${gameId}/signups`);
        if (!res.ok) return;
        const data = await res.json();
        const list = Array.isArray(data) ? data : data?.items ?? [];
        if (!cancelled) {
          setSignedUpPlayers(
            list.map((row: Record<string, unknown>, idx: number) => ({
              id: String(row.player_id ?? row.playerId ?? row.id ?? idx),
              name: String(row.player_name ?? row.name ?? `Игрок ${idx + 1}`),
              username: (row.telegram_username ?? row.username ?? null) as string | null,
            }))
          );
        }
      } catch {
        // Ошибка загрузки списка записавшихся на игру
      }
    };
    loadSignups();
    return () => {
      cancelled = true;
    };
  }, [apiBaseUrl, gameId]);

  const handleAddTeam = () => {
    const trimmed = newTeamName.trim() || `Команда ${teams.length + 1}`;
    const created: LineupTeam = {
      id: `team-${crypto.randomUUID()}`,
      name: trimmed,
      playerIds: [],
    };
    setTeams((prev) => [...prev, created]);
    setNewTeamName("");
  };

  const handleRenameTeam = (teamId: string, nextName: string) => {
    setTeams((prev) =>
      prev.map((t) => (t.id === teamId ? { ...t, name: nextName } : t))
    );
  };

  const openAddPlayersModal = (team: LineupTeam) => {
    setPickerTeamId(team.id);
    setSelectedIds([...team.playerIds]);
  };

  const togglePlayerSelection = (playerId: string) => {
    setSelectedIds((prev) =>
      prev.includes(playerId) ? prev.filter((id) => id !== playerId) : [...prev, playerId]
    );
  };

  const confirmAddPlayers = () => {
    if (!pickerTeamId) return;
    setTeams((prev) =>
      prev.map((t) =>
        t.id === pickerTeamId
          ? { ...t, playerIds: Array.from(new Set(selectedIds)) }
          : t
      )
    );
    setPickerTeamId(null);
    setSelectedIds([]);
  };

  const removePlayerFromTeam = (teamId: string, playerId: string) => {
    setTeams((prev) =>
      prev.map((t) =>
        t.id === teamId
          ? { ...t, playerIds: t.playerIds.filter((id) => id !== playerId) }
          : t
      )
    );
  };

  const playerMap = new Map(signedUpPlayers.map((p) => [p.id, p]));
  const activePickerTeam = teams.find((t) => t.id === pickerTeamId) ?? null;

  return (
    <div className="container py-3 text-light" style={{ maxWidth: 540 }}>
      <div className="d-flex align-items-center justify-content-between gap-2 mb-3">
        <button
          type="button"
          className="btn btn-outline-secondary btn-sm text-light"
          onClick={onBack}
        >
          ← К матчу
        </button>
        <span className="badge text-bg-secondary">{communityId.slice(0, 8)}</span>
      </div>

      <h1 className="h5 fw-bold mb-3">Составы</h1>

      {/* Список записавшихся на игру */}
      <div className="card bg-dark text-light border border-secondary p-3 mb-3">
        <div className="fw-semibold mb-2">
          Записавшиеся на игру ({signedUpPlayers.length})
        </div>
        {signedUpPlayers.length === 0 ? (
          <div className="small text-secondary">Список записавшихся пуст</div>
        ) : (
          <div className="d-grid gap-2">
            {signedUpPlayers.map((player) => (
              <div
                key={player.id}
                className="border border-secondary rounded px-3 py-2 d-flex justify-content-between align-items-center"
              >
                <div>
                  <div className="fw-semibold">{player.name}</div>
                  {player.username && (
                    <div className="small text-secondary">{player.username}</div>
                  )}
                </div>
              </div>
            ))}
          </div>
        )}
      </div>

      {/* Блок команд: добавление команды, смена названия, множественный выбор игроков */}
      <div className="card bg-dark text-light border border-secondary p-3 mb-3">
        <div className="fw-semibold mb-2">Команды</div>

        <div className="input-group mb-3">
          <input
            type="text"
            className="form-control bg-dark text-light border-secondary"
            placeholder="Название новой команды"
            value={newTeamName}
            onChange={(e) => setNewTeamName(e.target.value)}
          />
          <button
            type="button"
            className="btn btn-outline-info fw-semibold"
            onClick={handleAddTeam}
          >
            + Команда
          </button>
        </div>

        <div className="d-grid gap-3">
          {teams.map((team) => (
            <div key={team.id} className="border border-secondary rounded p-3">
              <div className="d-flex gap-2 mb-2">
                <input
                  type="text"
                  aria-label="Название команды"
                  className="form-control form-control-sm bg-dark text-light border-secondary fw-semibold"
                  value={team.name}
                  onChange={(e) => handleRenameTeam(team.id, e.target.value)}
                />
                <button
                  type="button"
                  className="btn btn-sm btn-primary text-nowrap"
                  onClick={() => openAddPlayersModal(team)}
                >
                  Добавить игроков
                </button>
              </div>

              {team.playerIds.length === 0 ? (
                <div className="small text-secondary">Игроки не выбраны</div>
              ) : (
                <div className="d-grid gap-1">
                  {team.playerIds.map((pid) => {
                    const p = playerMap.get(pid);
                    return (
                      <div
                        key={pid}
                        className="d-flex justify-content-between align-items-center border border-secondary rounded px-2 py-1 small"
                      >
                        <span>{p ? p.name : pid}</span>
                        <button
                          type="button"
                          className="btn btn-sm btn-outline-danger py-0 px-2"
                          onClick={() => removePlayerFromTeam(team.id, pid)}
                        >
                          ×
                        </button>
                      </div>
                    );
                  })}
                </div>
              )}
            </div>
          ))}
        </div>
      </div>

      <button
        type="button"
        className="btn btn-success w-100 py-2 fw-semibold"
        onClick={onBack}
      >
        Вернуться к матчу
      </button>

      {/* Попап выбора сразу нескольких игроков */}
      {activePickerTeam && (
        <div
          className="modal fade show d-block bg-dark bg-opacity-75"
          role="dialog"
          aria-modal="true"
          onClick={() => setPickerTeamId(null)}
        >
          <div
            className="modal-dialog modal-dialog-centered px-2"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="modal-content bg-dark text-light border border-secondary">
              <div className="modal-header border-secondary">
                <h5 className="modal-title fs-6 fw-bold mb-0">
                  Игроки для «{activePickerTeam.name}» ({selectedIds.length})
                </h5>
                <button
                  type="button"
                  className="btn-close btn-close-white"
                  aria-label="Закрыть"
                  onClick={() => setPickerTeamId(null)}
                />
              </div>

              <div className="modal-body">
                {signedUpPlayers.length === 0 ? (
                  <div className="small text-secondary mb-3">
                    Нет записавшихся игроков для выбора.
                  </div>
                ) : (
                  <div
                    className="d-grid gap-2 mb-3 overflow-auto"
                    style={{ maxHeight: 280 }}
                  >
                    {signedUpPlayers.map((player) => {
                      const checked = selectedIds.includes(player.id);
                      return (
                        <label
                          key={player.id}
                          className="d-flex align-items-center gap-2 border border-secondary rounded px-3 py-2 user-select-none"
                        >
                          <input
                            type="checkbox"
                            className="form-check-input mt-0"
                            checked={checked}
                            onChange={() => togglePlayerSelection(player.id)}
                          />
                          <span className="fw-semibold">{player.name}</span>
                        </label>
                      );
                    })}
                  </div>
                )}

                <div className="d-flex gap-2">
                  <button
                    type="button"
                    className="btn btn-outline-secondary text-light flex-fill py-2"
                    onClick={() => setPickerTeamId(null)}
                  >
                    Отмена
                  </button>
                  <button
                    type="button"
                    className="btn btn-primary flex-fill py-2 fw-semibold"
                    onClick={confirmAddPlayers}
                  >
                    Сохранить ({selectedIds.length})
                  </button>
                </div>
              </div>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};