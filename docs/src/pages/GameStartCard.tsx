import React from "react";
import type { GameSummaryItem } from "../features/match-tracker/match-tracker.api";
import { formatGameStatus } from "../shared/game-status";
import {
  ACCENT_COLOR,
  DARK_INK_COLOR,
  PRIMARY_BTN_STYLE,
  RUSSO_ONE_STYLE,
} from "../pages/live_match/matchPage.types";
import { formatTimeRange, type GameEditDraft } from "./gamesList.helpers";

export interface GameStartCardProps {
  game: GameSummaryItem;
  mode: "started" | "ready";
  canManage: boolean;
  isOpening: boolean;
  isStarting: boolean;
  isAnyOpening: boolean;
  isAnyStarting: boolean;
  isEditing: boolean;
  isSavingEdit: boolean;
  editDraft: GameEditDraft;
  onChangeEditDraft: (draft: GameEditDraft) => void;
  onOpenLiveGame: (game: GameSummaryItem) => void;
  onRequestStartGame: (game: GameSummaryItem) => void;
  onStartEdit: (game: GameSummaryItem) => void;
  onCancelEdit: () => void;
  onSaveEdit: (e: React.FormEvent, gameId: string) => void;
}

export const GameStartCard: React.FC<GameStartCardProps> = ({
  game: g,
  mode,
  canManage,
  isOpening,
  isStarting,
  isAnyOpening,
  isAnyStarting,
  isEditing,
  isSavingEdit,
  editDraft,
  onChangeEditDraft,
  onOpenLiveGame,
  onRequestStartGame,
  onStartEdit,
  onCancelEdit,
  onSaveEdit,
}) => {
  const liveAllowed = canManage && mode === "started";

  return (
    <div className="card bg-body-tertiary text-light border border-secondary-subtle rounded-3 p-3">
      <div className="d-flex justify-content-between align-items-start gap-2">
        <div className="flex-grow-1 min-w-0">
          <div className="d-flex align-items-center flex-wrap gap-2">
            <span
              className="text-uppercase fs-6"
              style={{ ...RUSSO_ONE_STYLE, color: ACCENT_COLOR }}
            >
              {g.title || `Игра ${g.game_date}`}
            </span>
            <span
              className="badge border text-uppercase"
              style={{
                ...RUSSO_ONE_STYLE,
                backgroundColor: mode === "started" ? ACCENT_COLOR : DARK_INK_COLOR,
                borderColor: mode === "started" ? DARK_INK_COLOR : "#6c757d",
                color: mode === "started" ? DARK_INK_COLOR : ACCENT_COLOR,
              }}
            >
              {formatGameStatus(g.status)}
            </span>
          </div>

          <div
            className="small text-body-secondary mt-1"
            style={{ fontVariantNumeric: "tabular-nums" }}
          >
            {g.game_date} · {formatTimeRange(g.start_time, g.end_time)}
          </div>
          <div
            className="small mt-1"
            style={{
              color: ACCENT_COLOR,
              fontVariantNumeric: "tabular-nums",
            }}
          >
            Записано: {g.confirmed_count}/{g.player_limit}
            {g.reserve_count > 0 ? ` · Резерв: ${g.reserve_count}` : ""}
          </div>
        </div>

        <div className="d-flex align-items-center gap-2 flex-shrink-0">
          {mode === "started" ? (
            <button
              type="button"
              className="btn btn-sm d-inline-flex align-items-center justify-content-center p-0"
              style={{
                ...PRIMARY_BTN_STYLE,
                width: "34px",
                height: "34px",
              }}
              disabled={!liveAllowed || isAnyOpening || isEditing}
              aria-label="Перейти в лайв-матч"
              title={
                !canManage
                  ? "Доступно только админам и владельцу"
                  : "Перейти в лайв-матч"
              }
              onClick={() => onOpenLiveGame(g)}
            >
              {isOpening ? (
                <span
                  className="spinner-border spinner-border-sm"
                  style={{ color: DARK_INK_COLOR }}
                  role="status"
                  aria-hidden="true"
                />
              ) : (
                <svg
                  xmlns="http://www.w3.org/2000/svg"
                  width="15"
                  height="15"
                  viewBox="0 0 24 24"
                  fill="none"
                  stroke="currentColor"
                  strokeWidth="2.3"
                  strokeLinecap="round"
                  strokeLinejoin="round"
                  style={{ color: DARK_INK_COLOR }}
                  aria-hidden="true"
                >
                  <polygon points="6 4 20 12 6 20 6 4" />
                </svg>
              )}
            </button>
          ) : (
            <button
              type="button"
              className="btn btn-sm text-uppercase py-1 px-2"
              style={PRIMARY_BTN_STYLE}
              disabled={!canManage || isAnyStarting || isEditing}
              title={
                !canManage
                  ? "Запускать игру могут только админы и владелец"
                  : undefined
              }
              onClick={() => onRequestStartGame(g)}
            >
              {isStarting ? "Запуск..." : "Стартовать игру"}
            </button>
          )}

          {canManage && (
            <button
              type="button"
              className="btn btn-sm btn-outline-secondary d-inline-flex align-items-center justify-content-center p-0"
              style={{ width: "34px", height: "34px" }}
              disabled={isSavingEdit}
              aria-label={isEditing ? "Отменить редактирование" : "Редактировать игру"}
              title={isEditing ? "Отменить редактирование" : "Редактировать игру"}
              onClick={() => (isEditing ? onCancelEdit() : onStartEdit(g))}
            >
              {isEditing ? (
                <svg
                  xmlns="http://www.w3.org/2000/svg"
                  width="15"
                  height="15"
                  viewBox="0 0 24 24"
                  fill="none"
                  stroke="currentColor"
                  strokeWidth="2.2"
                  strokeLinecap="round"
                  strokeLinejoin="round"
                  aria-hidden="true"
                >
                  <path d="M18 6 6 18" />
                  <path d="m6 6 12 12" />
                </svg>
              ) : (
                <svg
                  xmlns="http://www.w3.org/2000/svg"
                  width="15"
                  height="15"
                  viewBox="0 0 24 24"
                  fill="none"
                  stroke="currentColor"
                  strokeWidth="2.2"
                  strokeLinecap="round"
                  strokeLinejoin="round"
                  aria-hidden="true"
                >
                  <path d="M12 20h9" />
                  <path d="M16.5 3.5a2.12 2.12 0 0 1 3 3L7 19l-4 1 1-4Z" />
                </svg>
              )}
            </button>
          )}
        </div>
      </div>

      {isEditing && canManage && (
        <form
          onSubmit={(e) => onSaveEdit(e, g.id)}
          className="mt-3 pt-3 border-top border-secondary d-grid gap-2"
        >
          <div>
            <label className="form-label small mb-1">Название</label>
            <input
              type="text"
              className="form-control form-control-sm bg-dark text-light border-secondary-subtle"
              value={editDraft.title}
              onChange={(e) =>
                onChangeEditDraft({ ...editDraft, title: e.target.value })
              }
            />
          </div>

          <div className="row g-2">
            <div className="col-12 col-sm-4">
              <label className="form-label small mb-1">Дата</label>
              <input
                type="date"
                className="form-control form-control-sm bg-dark text-light border-secondary-subtle"
                style={{ fontVariantNumeric: "tabular-nums" }}
                value={editDraft.game_date}
                onChange={(e) =>
                  onChangeEditDraft({ ...editDraft, game_date: e.target.value })
                }
              />
            </div>
            <div className="col-6 col-sm-4">
              <label className="form-label small mb-1">Начало</label>
              <input
                type="time"
                className="form-control form-control-sm bg-dark text-light border-secondary-subtle"
                style={{ fontVariantNumeric: "tabular-nums" }}
                value={editDraft.start_time}
                onChange={(e) =>
                  onChangeEditDraft({ ...editDraft, start_time: e.target.value })
                }
              />
            </div>
            <div className="col-6 col-sm-4">
              <label className="form-label small mb-1">Окончание</label>
              <input
                type="time"
                className="form-control form-control-sm bg-dark text-light border-secondary-subtle"
                style={{ fontVariantNumeric: "tabular-nums" }}
                value={editDraft.end_time}
                onChange={(e) =>
                  onChangeEditDraft({ ...editDraft, end_time: e.target.value })
                }
              />
            </div>
          </div>

          <div className="row g-2">
            <div className="col-6 col-sm-4">
              <label className="form-label small mb-1">Лимит игроков</label>
              <input
                type="number"
                min={1}
                max={100}
                className="form-control form-control-sm bg-dark text-light border-secondary-subtle"
                style={{ fontVariantNumeric: "tabular-nums" }}
                value={editDraft.player_limit}
                onChange={(e) =>
                  onChangeEditDraft({
                    ...editDraft,
                    player_limit: e.target.value,
                  })
                }
              />
            </div>
            <div className="col-6 col-sm-4">
              <label className="form-label small mb-1">Взнос</label>
              <input
                type="number"
                min={0}
                step="0.01"
                className="form-control form-control-sm bg-dark text-light border-secondary-subtle"
                style={{ fontVariantNumeric: "tabular-nums" }}
                value={editDraft.entry_fee}
                onChange={(e) =>
                  onChangeEditDraft({ ...editDraft, entry_fee: e.target.value })
                }
              />
            </div>
            <div className="col-12 col-sm-4">
              <label className="form-label small mb-1">Статус</label>
              <select
                className="form-select form-select-sm bg-dark text-light border-secondary-subtle"
                value={editDraft.status}
                onChange={(e) =>
                  onChangeEditDraft({ ...editDraft, status: e.target.value })
                }
              >
                <option value="scheduled">Запланирована</option>
                <option value="live">Идёт матч</option>
                <option value="completed">Завершена</option>
                <option value="closed">Закрыта</option>
                <option value="cancelled">Отменена</option>
              </select>
            </div>
          </div>

          <div className="d-flex justify-content-end gap-2 mt-1">
            <button
              type="button"
              className="btn btn-sm btn-outline-secondary text-uppercase"
              style={RUSSO_ONE_STYLE}
              disabled={isSavingEdit}
              onClick={onCancelEdit}
            >
              Отмена
            </button>
            <button
              type="submit"
              className="btn btn-sm text-uppercase"
              style={PRIMARY_BTN_STYLE}
              disabled={isSavingEdit}
            >
              {isSavingEdit ? "Сохранение..." : "Сохранить"}
            </button>
          </div>
        </form>
      )}
    </div>
  );
};
