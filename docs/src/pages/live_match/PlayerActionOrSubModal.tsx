import React, { useEffect, useMemo } from "react";
import {
  DARK_INK_COLOR,
  NEGATIVE_ACTION_BTN_STYLE,
  POSITIVE_ACTION_BTN_STYLE,
  PRIMARY_BTN_STYLE,
  RUSSO_ONE_STYLE,
  ensureRussoOneFontLoaded,
  type CommunityActionItem,
  type MatchPlayer,
} from "./matchPage.types";

export interface PlayerActionOrSubModalProps {
  activePlayer: MatchPlayer;
  subMode: boolean;
  actions: CommunityActionItem[];
  actionsLoading: boolean;
  benchPlayers: MatchPlayer[];
  getTeamName: (teamId: string) => string;
  onClose: () => void;
  onEnterSubMode: () => void;
  onExitSubMode: () => void;
  onSelectAction: (action: CommunityActionItem) => void;
  onSubstitute: (replacement: MatchPlayer) => void;
  onRevertSubstitution?: () => void;
}

function resolveActionWeight(act: CommunityActionItem): number {
  if (typeof act.points === "number" && act.points !== 0) {
    return act.points;
  }
  const deltaSum = (act.deltaLeft ?? 0) + (act.deltaRight ?? 0);
  if (deltaSum !== 0) {
    return deltaSum;
  }
  if (act.title.includes("(+)")) return 1;
  if (act.title.includes("(-)")) return -1;
  return act.points ?? 0;
}

function getActionButtonStyle(weight: number): React.CSSProperties {
  if (weight > 0) {
    return POSITIVE_ACTION_BTN_STYLE;
  }
  if (weight < 0) {
    return NEGATIVE_ACTION_BTN_STYLE;
  }
  return PRIMARY_BTN_STYLE;
}

export const PlayerActionOrSubModal: React.FC<PlayerActionOrSubModalProps> = ({
  activePlayer,
  subMode,
  actions,
  actionsLoading,
  benchPlayers,
  getTeamName,
  onClose,
  onEnterSubMode,
  onExitSubMode,
  onSelectAction,
  onSubstitute,
  onRevertSubstitution,
}) => {
  const sortedActions = useMemo(() => {
    return actions
      .map((act, index) => ({
        act,
        weight: resolveActionWeight(act),
        index,
      }))
      .sort((a, b) => {
        if (b.weight !== a.weight) {
          return b.weight - a.weight;
        }
        const byTitle = a.act.title.localeCompare(b.act.title, "ru", {
          sensitivity: "base",
        });
        return byTitle !== 0 ? byTitle : a.index - b.index;
      })
      .map((entry) => ({ act: entry.act, weight: entry.weight }));
  }, [actions]);

  const availableReplacements = useMemo(
    () =>
      benchPlayers
        .filter((p) => p.id !== activePlayer.id && p.teamId !== activePlayer.teamId)
        .sort((a, b) =>
          a.name.localeCompare(b.name, "ru", { sensitivity: "base" })
        ),
    [activePlayer.id, activePlayer.teamId, benchPlayers]
  );

  const canRevertSub = Boolean(
    activePlayer.isSubstitute &&
      activePlayer.replacedPlayerId &&
      onRevertSubstitution
  );

  useEffect(() => {
    ensureRussoOneFontLoaded();
  }, []);

  useEffect(() => {
    const prevOverflow = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    return () => {
      document.body.style.overflow = prevOverflow;
    };
  }, []);

  useEffect(() => {
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === "Escape") {
        if (subMode) {
          onExitSubMode();
        } else {
          onClose();
        }
      }
    };
    window.addEventListener("keydown", handleKeyDown);
    return () => window.removeEventListener("keydown", handleKeyDown);
  }, [onClose, onExitSubMode, subMode]);

  return (
    <div data-bs-theme="dark" className="text-light">
      <div className="modal-backdrop show" />
      <div
        className="modal fade show d-block"
        role="dialog"
        aria-modal="true"
        tabIndex={-1}
        onClick={onClose}
      >
        <div
          className="modal-dialog modal-dialog-centered px-2"
          onClick={(e) => e.stopPropagation()}
        >
          <div className="modal-content bg-body-tertiary text-light border border-secondary-subtle rounded-3">
            <div className="modal-header border-secondary">
              <div>
                <h5
                  className="modal-title fs-6 text-uppercase mb-0"
                  style={RUSSO_ONE_STYLE}
                >
                  {activePlayer.name}
                </h5>
                <div className="small text-body-secondary">
                  {getTeamName(activePlayer.teamId)}
                </div>
              </div>
              <button
                type="button"
                className="btn-close btn-close-white"
                aria-label="Закрыть"
                onClick={onClose}
              />
            </div>

            <div className="modal-body bg-dark border-top border-secondary rounded-bottom-3">
              {!subMode ? (
                <>
                  <div
                    className="small text-body-secondary text-uppercase mb-2"
                    style={RUSSO_ONE_STYLE}
                  >
                    Активности
                  </div>
                  {actionsLoading ? (
                    <div className="small text-body-secondary py-2">
                      Загрузка...
                    </div>
                  ) : sortedActions.length === 0 ? (
                    <div className="small text-body-secondary py-2">
                      Нет активностей в сообществе
                    </div>
                  ) : (
                    <div className="d-grid gap-2 mb-3">
                      {sortedActions.map(({ act, weight }) => (
                        <button
                          key={act.id}
                          type="button"
                          className="btn text-start py-2 text-uppercase"
                          style={getActionButtonStyle(weight)}
                          onClick={() => onSelectAction(act)}
                        >
                          {act.title}
                        </button>
                      ))}
                    </div>
                  )}

                  <hr className="border-secondary" />

                  <div className="d-grid gap-2">
                    <button
                      type="button"
                      className="btn w-100 py-2 text-uppercase"
                      style={PRIMARY_BTN_STYLE}
                      onClick={onEnterSubMode}
                    >
                      ⇄ Замена
                    </button>

                    {canRevertSub && (
                      <button
                        type="button"
                        className="btn w-100 py-2 text-uppercase"
                        style={PRIMARY_BTN_STYLE}
                        onClick={onRevertSubstitution}
                      >
                        ↩ Обратная замена
                        {activePlayer.replacedPlayerName
                          ? ` (${activePlayer.replacedPlayerName})`
                          : ""}
                      </button>
                    )}
                  </div>
                </>
              ) : (
                <>
                  <div
                    className="small text-body-secondary text-uppercase mb-2"
                    style={RUSSO_ONE_STYLE}
                  >
                    Выберите игрока для замены ({activePlayer.name})
                  </div>

                  {canRevertSub && (
                    <button
                      type="button"
                      className="btn w-100 py-2 text-uppercase mb-2"
                      style={PRIMARY_BTN_STYLE}
                      onClick={onRevertSubstitution}
                    >
                      ↩ Обратная замена
                      {activePlayer.replacedPlayerName
                        ? ` (${activePlayer.replacedPlayerName})`
                        : ""}
                    </button>
                  )}

                  {availableReplacements.length === 0 ? (
                    <div className="small text-body-secondary py-2 mb-3">
                      Нет доступных игроков вне этого состава
                    </div>
                  ) : (
                    <div className="d-grid gap-2 mb-3">
                      {availableReplacements.map((candidate) => (
                        <button
                          key={candidate.id}
                          type="button"
                          className="btn text-start py-2 text-uppercase"
                          style={PRIMARY_BTN_STYLE}
                          onClick={() => onSubstitute(candidate)}
                        >
                          {candidate.name}{" "}
                          <span
                            className="small"
                            style={{ color: DARK_INK_COLOR, opacity: 0.8 }}
                          >
                            ({getTeamName(candidate.teamId)})
                          </span>
                        </button>
                      ))}
                    </div>
                  )}
                  <button
                    type="button"
                    className="btn w-100 py-2 text-uppercase"
                    style={PRIMARY_BTN_STYLE}
                    onClick={onExitSubMode}
                  >
                    Назад к активностям
                  </button>
                </>
              )}
            </div>
          </div>
        </div>
      </div>
    </div>
  );
};
