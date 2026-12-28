import React, { useEffect, useMemo, useState } from "react";
import type { SignupParticipant } from "../../features/signups/signups.api";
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

interface AddPlayersModalProps {
  open: boolean;
  playerLimit: number;
  suggestedList: SignupParticipant[];
  availablePlayers: CommunityPlayerItem[];
  busyEntryId: string | null;
  isLoadingPlayers: boolean;
  isSubmitting: boolean;
  onClose: () => void;
  onApproveSuggested: (
    participant: SignupParticipant,
    placement: AdminPlacementMode
  ) => void;
  onRejectSuggested: (participant: SignupParticipant) => void;
  onAddFromDb: (playerIds: string[], placement: AdminPlacementMode) => void;
}

function getSuggestedLabel(entry: SignupParticipant): string {
  const rec = entry as unknown as Record<string, unknown>;
  const rawName =
    (typeof rec.name === "string" && rec.name.trim()) ||
    (typeof rec.display_name === "string" && rec.display_name.trim()) ||
    (typeof rec.full_name === "string" && rec.full_name.trim()) ||
    (typeof rec.player_name === "string" && rec.player_name.trim()) ||
    "";
  const rawUsername =
    (typeof rec.username === "string" && rec.username.trim()) ||
    (typeof rec.tg_username === "string" && rec.tg_username.trim()) ||
    "";
  const cleanUsername = rawUsername
    ? `@${rawUsername.replace(/^@+/, "")}`
    : "";

  if (rawName && cleanUsername) return `${rawName} · ${cleanUsername}`;
  return (
    rawName ||
    cleanUsername ||
    (entry.tg_user_id ? `TG ${entry.tg_user_id}` : `Игрок ${entry.player_id}`)
  );
}

export const AddPlayersModal: React.FC<AddPlayersModalProps> = ({
  open,
  playerLimit,
  suggestedList,
  availablePlayers,
  busyEntryId,
  isLoadingPlayers,
  isSubmitting,
  onClose,
  onApproveSuggested,
  onRejectSuggested,
  onAddFromDb,
}) => {
  const [tab, setTab] = useState<"suggested" | "db">(
    suggestedList.length > 0 ? "suggested" : "db"
  );
  const [placement, setPlacement] =
    useState<AdminPlacementMode>("confirmed_tail");
  const [search, setSearch] = useState("");
  const [selectedIds, setSelectedIds] = useState<string[]>([]);

  const isBusy = isSubmitting || busyEntryId !== null;

  useEffect(() => {
    if (!open) return;
    setTab(suggestedList.length > 0 ? "suggested" : "db");
    setSearch("");
    setSelectedIds([]);
  }, [open, suggestedList.length]);

  useEffect(() => {
    if (!open) return;
    const prevOverflow = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key === "Escape" && !isBusy) {
        onClose();
      }
    };
    window.addEventListener("keydown", handleKeyDown);
    return () => {
      document.body.style.overflow = prevOverflow;
      window.removeEventListener("keydown", handleKeyDown);
    };
  }, [open, isBusy, onClose]);

  const selectedSet = useMemo(() => new Set(selectedIds), [selectedIds]);

  const filteredPlayers = useMemo(() => {
    const q = search.trim().toLowerCase().replace(/^@+/, "");
    if (!q) return availablePlayers;
    return availablePlayers.filter((p) => {
      const n = p.name.toLowerCase().includes(q);
      const cleanUsername = (p.username ?? "").toLowerCase().replace(/^@+/, "");
      const u = cleanUsername ? cleanUsername.includes(q) : false;
      return n || u;
    });
  }, [availablePlayers, search]);

  if (!open) return null;

  const toggleId = (id: string) => {
    setSelectedIds((prev) =>
      prev.includes(id) ? prev.filter((x) => x !== id) : [...prev, id]
    );
  };

  return (
    <div
      className="position-fixed top-0 start-0 w-100 h-100 d-flex align-items-center justify-content-center p-3"
      style={{ backgroundColor: "rgba(0,0,0,0.72)", zIndex: 1060 }}
      role="dialog"
      aria-modal="true"
      onClick={() => {
        if (!isBusy) onClose();
      }}
    >
      <div
        data-bs-theme="dark"
        className="card bg-dark text-light border border-secondary rounded-3 w-100"
        style={{
          maxWidth: 460,
          maxHeight: "88vh",
          overflowY: "auto",
          fontVariantNumeric: "tabular-nums",
        }}
        onClick={(e) => e.stopPropagation()}
      >
        <div className="card-body p-3">
          <div className="d-flex justify-content-between align-items-center mb-2">
            <div
              className="small text-uppercase"
              style={{ ...RUSSO_ONE_STYLE, color: ACCENT_COLOR }}
            >
              Добавление игроков
            </div>
            <button
              type="button"
              className="btn-close btn-close-white"
              aria-label="Закрыть"
              disabled={isBusy}
              onClick={onClose}
            />
          </div>

          <div className="btn-group w-100 mb-3" role="group">
            <button
              type="button"
              className={`btn btn-sm ${
                tab === "suggested"
                  ? "btn-primary"
                  : "btn-outline-secondary text-light"
              }`}
              disabled={isBusy}
              onClick={() => setTab("suggested")}
            >
              Предложенные ({suggestedList.length})
            </button>
            <button
              type="button"
              className={`btn btn-sm ${
                tab === "db"
                  ? "btn-primary"
                  : "btn-outline-secondary text-light"
              }`}
              disabled={isBusy}
              onClick={() => setTab("db")}
            >
              Из базы ({availablePlayers.length})
            </button>
          </div>

          <div className="mb-2">
            <label className="form-label small text-body-secondary mb-1">
              Размещение
            </label>
            <select
              className="form-select form-select-sm bg-body-tertiary text-light border-secondary"
              value={placement}
              disabled={isBusy}
              onChange={(e) =>
                setPlacement(e.target.value as AdminPlacementMode)
              }
            >
              <option value="confirmed_tail">
                В конец основы (слот {playerLimit}/{playerLimit})
              </option>
              <option value="auto">Авто (основа / резерв)</option>
              <option value="reserve">В резерв</option>
            </select>
          </div>

          {tab === "suggested" ? (
            suggestedList.length === 0 ? (
              <div className="small text-body-secondary py-3">
                Предложенных игроков нет
              </div>
            ) : (
              <div className="d-flex flex-column gap-2">
                {suggestedList.map((entry) => {
                  const label = getSuggestedLabel(entry);
                  const busy = busyEntryId === entry.id || isSubmitting;
                  return (
                    <div
                      key={entry.id}
                      className="d-flex align-items-center justify-content-between gap-2 border border-secondary-subtle rounded-2 px-2 py-2"
                    >
                      <div className="small fw-semibold text-truncate">
                        {label}
                      </div>
                      <div className="d-flex gap-1 flex-shrink-0">
                        <button
                          type="button"
                          className="btn btn-success btn-sm py-0 px-2"
                          disabled={busy}
                          onClick={() => onApproveSuggested(entry, placement)}
                        >
                          В основу
                        </button>
                        <button
                          type="button"
                          className="btn btn-outline-secondary btn-sm py-0 px-2 text-light"
                          disabled={busy}
                          onClick={() => onApproveSuggested(entry, "reserve")}
                        >
                          Резерв
                        </button>
                        <button
                          type="button"
                          className="btn btn-outline-danger btn-sm py-0 px-2"
                          aria-label={`Отклонить ${label}`}
                          disabled={busy}
                          onClick={() => onRejectSuggested(entry)}
                        >
                          ×
                        </button>
                      </div>
                    </div>
                  );
                })}
              </div>
            )
          ) : (
            <>
              <input
                type="search"
                className="form-control form-control-sm bg-body-tertiary text-light border-secondary mb-2"
                placeholder="Поиск по имени или @username..."
                value={search}
                disabled={isLoadingPlayers || isBusy}
                onChange={(e) => setSearch(e.target.value)}
              />
              <div
                className="border border-secondary-subtle rounded-2 p-2 mb-3 d-flex flex-column gap-1"
                style={{ maxHeight: 220, overflowY: "auto" }}
              >
                {isLoadingPlayers ? (
                  <div className="small text-body-secondary">Загрузка...</div>
                ) : filteredPlayers.length === 0 ? (
                  <div className="small text-body-secondary">
                    Нет доступных игроков
                  </div>
                ) : (
                  filteredPlayers.map((p) => {
                    const checked = selectedSet.has(p.id);
                    return (
                      <label
                        key={p.id}
                        className="form-check d-flex justify-content-between align-items-center m-0 py-1 px-2"
                      >
                        <span className="small text-truncate">
                          {p.name}
                          {p.username
                            ? ` · @${p.username.replace(/^@+/, "")}`
                            : ""}
                        </span>
                        <input
                          type="checkbox"
                          className="form-check-input"
                          checked={checked}
                          disabled={isBusy}
                          onChange={() => toggleId(p.id)}
                        />
                      </label>
                    );
                  })
                )}
              </div>
              <button
                type="button"
                className="btn btn-sm w-100 py-2 text-uppercase"
                style={PRIMARY_BTN_STYLE}
                disabled={selectedSet.size === 0 || isBusy}
                onClick={() => {
                  onAddFromDb(Array.from(selectedSet), placement);
                }}
              >
                {isSubmitting
                  ? "Добавляем..."
                  : `Добавить (${selectedSet.size})`}
              </button>
            </>
          )}
        </div>
      </div>
    </div>
  );
};
