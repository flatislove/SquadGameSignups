import React, { useMemo } from "react";
import type { AdminPlacementMode } from "./ManagementSignupDetailsPage.types";
import {
  ACCENT_COLOR,
  PRIMARY_BTN_STYLE,
  RUSSO_ONE_STYLE,
} from "../../pages/live_match/matchPage.types";

interface CommunityPlayerItem {
  id: string;
  name: string;
  username?: string | null;
}

interface AddPlayersFromDbCardProps {
  availablePlayers: CommunityPlayerItem[];
  selectedPlayerIds: string[];
  addPlacement: AdminPlacementMode;
  playerSearch: string;
  isLoading: boolean;
  isSubmitting: boolean;
  onPlacementChange: (placement: AdminPlacementMode) => void;
  onSearchChange: (value: string) => void;
  onTogglePlayer: (playerId: string) => void;
  onClearSelection: () => void;
  onSubmit: () => void;
}

export const AddPlayersFromDbCard: React.FC<AddPlayersFromDbCardProps> = ({
  availablePlayers,
  selectedPlayerIds,
  addPlacement,
  playerSearch,
  isLoading,
  isSubmitting,
  onPlacementChange,
  onSearchChange,
  onTogglePlayer,
  onClearSelection,
  onSubmit,
}) => {
  const selectedSet = useMemo(
    () => new Set(selectedPlayerIds),
    [selectedPlayerIds],
  );
  const selectedCount = selectedSet.size;

  return (
    <div
      data-bs-theme="dark"
      className="card bg-body-tertiary text-light border border-secondary-subtle rounded-3 mb-3"
      style={{ fontVariantNumeric: "tabular-nums" }}
    >
      <div className="card-body p-3">
        <div className="d-flex justify-content-between align-items-center gap-2 mb-2">
          <div
            className="small text-uppercase"
            style={{ ...RUSSO_ONE_STYLE, color: ACCENT_COLOR }}
          >
            Добавить игроков из базы
          </div>
          {selectedCount > 0 && (
            <button
              type="button"
              className="btn btn-link btn-sm p-0 small text-decoration-none flex-shrink-0"
              style={{ color: ACCENT_COLOR }}
              disabled={isSubmitting}
              onClick={onClearSelection}
            >
              Сбросить ({selectedCount})
            </button>
          )}
        </div>

        <div className="mb-2">
          <select
            aria-label="Куда добавить игроков"
            className="form-select form-select-sm bg-dark text-light border-secondary-subtle"
            value={addPlacement}
            disabled={isSubmitting}
            onChange={(e) =>
              onPlacementChange(e.target.value as AdminPlacementMode)
            }
          >
            <option value="auto">Размещение: авто (основа / резерв)</option>
            <option value="confirmed_tail">
              Размещение: в конец основного списка
            </option>
            <option value="reserve">Размещение: в резерв</option>
          </select>
        </div>

        <input
          type="search"
          className="form-control form-control-sm bg-dark text-light border-secondary-subtle mb-2"
          placeholder="Поиск по имени или @username..."
          aria-label="Поиск игроков из базы"
          value={playerSearch}
          disabled={isLoading || isSubmitting}
          onChange={(e) => onSearchChange(e.target.value)}
        />

        <div
          className="border border-secondary-subtle rounded-2 bg-dark p-2 mb-2 d-flex flex-column gap-1"
          style={{ maxHeight: "200px", overflowY: "auto" }}
        >
          {isLoading ? (
            <div className="small text-body-secondary">Загрузка игроков...</div>
          ) : availablePlayers.length === 0 ? (
            <div className="small text-body-secondary">Нет доступных игроков</div>
          ) : (
            availablePlayers.map((player) => {
              const checked = selectedSet.has(player.id);
              const cleanUsername = player.username
                ? `@${player.username.replace(/^@+/, "")}`
                : "";
              return (
                <div
                  key={player.id}
                  className="form-check form-switch form-check-reverse d-flex align-items-center justify-content-between gap-2 m-0 py-1 px-2 rounded-1"
                >
                  <label
                    htmlFor={`add-player-switch-${player.id}`}
                    className="form-check-label small text-truncate m-0 flex-grow-1"
                    style={{ cursor: isSubmitting ? "default" : "pointer" }}
                  >
                    {player.name}
                    {cleanUsername ? ` · ${cleanUsername}` : ""}
                  </label>
                  <input
                    id={`add-player-switch-${player.id}`}
                    type="checkbox"
                    role="switch"
                    aria-checked={checked}
                    className="form-check-input m-0 flex-shrink-0"
                    style={
                      checked
                        ? {
                            backgroundColor: ACCENT_COLOR,
                            borderColor: ACCENT_COLOR,
                          }
                        : undefined
                    }
                    checked={checked}
                    disabled={isSubmitting}
                    onChange={() => onTogglePlayer(player.id)}
                  />
                </div>
              );
            })
          )}
        </div>

        <button
          type="button"
          className="btn btn-sm w-100 py-2 text-uppercase"
          style={PRIMARY_BTN_STYLE}
          disabled={selectedCount === 0 || isSubmitting}
          onClick={onSubmit}
        >
          {isSubmitting
            ? "Добавляем..."
            : selectedCount > 0
              ? `Добавить (${selectedCount})`
              : "Добавить"}
        </button>
      </div>
    </div>
  );
};
