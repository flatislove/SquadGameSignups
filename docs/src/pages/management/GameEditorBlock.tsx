import React from "react";
import type {
  CommunityActionItem,
  GameMatchItem,
} from "../../features/match-tracker/match-tracker.api";
import {
  formatGameStatus,
  isClosedGameStatus,
} from "../../shared/game-status";
import {
  ACCENT_COLOR,
  DARK_INK_COLOR,
  PRIMARY_BTN_STYLE,
  RUSSO_ONE_STYLE,
} from "../../pages/live_match/matchPage.types";
import { DeleteSvgIcon, EditSvgIcon } from "./GameDetailsIcons";
import type { ActionDraft, Scores } from "./gameDetails.types";

interface GameEditorBlockProps {
  status: string;
  title: string;
  date: string;
  start: string;
  end: string;
  actions: CommunityActionItem[];
  matches: GameMatchItem[];
  teamNames: Map<string, string>;
  actionDrafts: Record<string, ActionDraft>;
  editingActionIds: Record<string, boolean>;
  deletedActionIds: Record<string, boolean>;
  scores: Scores;
  editingMatchIds: Record<string, boolean>;
  deletedMatchIds: Record<string, boolean>;
  isSaving: boolean;
  onTitleChange: (val: string) => void;
  onDateChange: (val: string) => void;
  onStartChange: (val: string) => void;
  onEndChange: (val: string) => void;
  onToggleActionEdit: (id: string) => void;
  onToggleActionDelete: (id: string) => void;
  onActionDraftChange: (id: string, next: ActionDraft) => void;
  onToggleMatchEdit: (id: string) => void;
  onToggleMatchDelete: (id: string) => void;
  onMatchScoreChange: (id: string, next: { a: number; b: number }) => void;
  onSubmit: (event: React.FormEvent) => void;
}

export const GameEditorBlock: React.FC<GameEditorBlockProps> = ({
  status,
  title,
  date,
  start,
  end,
  actions,
  matches,
  teamNames,
  actionDrafts,
  editingActionIds,
  deletedActionIds,
  scores,
  editingMatchIds,
  deletedMatchIds,
  isSaving,
  onTitleChange,
  onDateChange,
  onStartChange,
  onEndChange,
  onToggleActionEdit,
  onToggleActionDelete,
  onActionDraftChange,
  onToggleMatchEdit,
  onToggleMatchDelete,
  onMatchScoreChange,
  onSubmit,
}) => {
  const closedStatus = isClosedGameStatus(status);

  return (
    <form
      data-bs-theme="dark"
      onSubmit={onSubmit}
      className="card bg-body-tertiary border border-secondary-subtle rounded-3"
    >
      <div className="card-body d-grid gap-3">
        <div className="d-flex justify-content-between align-items-center gap-2">
          <div className="text-uppercase" style={RUSSO_ONE_STYLE}>
            Редактирование игры
          </div>
          <span
            className="badge border text-uppercase flex-shrink-0"
            style={{
              ...RUSSO_ONE_STYLE,
              backgroundColor: closedStatus ? DARK_INK_COLOR : ACCENT_COLOR,
              borderColor: closedStatus ? "#6c757d" : DARK_INK_COLOR,
              color: closedStatus ? "#adb5bd" : DARK_INK_COLOR,
            }}
          >
            {formatGameStatus(status)}
          </span>
        </div>

        <div className="d-grid gap-2">
          <div>
            <label className="form-label small mb-1">Название игры</label>
            <input
              type="text"
              className="form-control form-control-sm bg-dark text-light border-secondary-subtle"
              value={title}
              disabled={isSaving}
              onChange={(e) => onTitleChange(e.target.value)}
              aria-label="Название игры"
            />
          </div>
          <div className="row g-2">
            <div className="col-12">
              <label className="form-label small mb-1">Дата игры</label>
              <input
                type="date"
                aria-label="Дата игры"
                className="form-control form-control-sm bg-dark text-light border-secondary-subtle"
                style={{ fontVariantNumeric: "tabular-nums", colorScheme: "dark" }}
                value={date}
                disabled={isSaving}
                onChange={(e) => onDateChange(e.target.value)}
              />
            </div>
            <div className="col-6">
              <label className="form-label small mb-1">Начало</label>
              <input
                type="time"
                aria-label="Начало"
                className="form-control form-control-sm bg-dark text-light border-secondary-subtle"
                style={{ fontVariantNumeric: "tabular-nums", colorScheme: "dark" }}
                value={start}
                disabled={isSaving}
                onChange={(e) => onStartChange(e.target.value)}
              />
            </div>
            <div className="col-6">
              <label className="form-label small mb-1">Окончание</label>
              <input
                type="time"
                aria-label="Окончание"
                className="form-control form-control-sm bg-dark text-light border-secondary-subtle"
                style={{ fontVariantNumeric: "tabular-nums", colorScheme: "dark" }}
                value={end}
                disabled={isSaving}
                onChange={(e) => onEndChange(e.target.value)}
              />
            </div>
          </div>
        </div>

        <div className="border-top border-secondary-subtle pt-2">
          <div
            className="small text-uppercase text-body-secondary mb-2"
            style={{ ...RUSSO_ONE_STYLE, fontVariantNumeric: "tabular-nums" }}
          >
            Активности игры ({actions.length})
          </div>
          {actions.length === 0 ? (
            <div className="small text-body-secondary">Активностей пока нет.</div>
          ) : (
            <div className="d-grid gap-2">
              {actions.map((act) => {
                const draft = actionDrafts[act.id] ?? {
                  title: act.title,
                  points: act.points,
                };
                const isEditing = Boolean(editingActionIds[act.id]);
                const isMarkedDeleted = Boolean(deletedActionIds[act.id]);

                return (
                  <div
                    key={act.id}
                    className={`border rounded-3 p-2 bg-dark ${
                      isMarkedDeleted
                        ? "border-danger opacity-75"
                        : "border-secondary-subtle"
                    }`}
                  >
                    <div className="d-flex justify-content-between align-items-center gap-2">
                      <div
                        className={`small min-w-0 flex-grow-1 text-truncate ${
                          isMarkedDeleted
                            ? "text-decoration-line-through text-danger"
                            : ""
                        }`}
                        style={{ fontVariantNumeric: "tabular-nums" }}
                      >
                        {draft.title || act.title} (
                        {draft.points > 0 ? "+" : ""}
                        {draft.points})
                        {isMarkedDeleted ? " · будет удалена" : ""}
                      </div>
                      <div className="d-flex gap-1 flex-shrink-0">
                        <button
                          type="button"
                          className={`btn btn-sm d-inline-flex align-items-center ${
                            isEditing && !isMarkedDeleted
                              ? ""
                              : "btn-outline-secondary"
                          }`}
                          style={
                            isEditing && !isMarkedDeleted
                              ? {
                                  backgroundColor: ACCENT_COLOR,
                                  borderColor: ACCENT_COLOR,
                                  color: DARK_INK_COLOR,
                                }
                              : undefined
                          }
                          title="Редактировать активность"
                          aria-label="Редактировать активность"
                          aria-pressed={isEditing && !isMarkedDeleted}
                          disabled={isSaving}
                          onClick={() => onToggleActionEdit(act.id)}
                        >
                          <EditSvgIcon />
                        </button>
                        <button
                          type="button"
                          className={`btn btn-sm d-inline-flex align-items-center ${
                            isMarkedDeleted
                              ? "btn-danger"
                              : "btn-outline-danger"
                          }`}
                          title={
                            isMarkedDeleted
                              ? "Отменить удаление активности"
                              : "Удалить активность"
                          }
                          aria-label={
                            isMarkedDeleted
                              ? "Отменить удаление активности"
                              : "Удалить активность"
                          }
                          aria-pressed={isMarkedDeleted}
                          disabled={isSaving}
                          onClick={() => onToggleActionDelete(act.id)}
                        >
                          <DeleteSvgIcon />
                        </button>
                      </div>
                    </div>

                    {isEditing && !isMarkedDeleted && (
                      <div className="row g-2 mt-2">
                        <div className="col-8">
                          <input
                            type="text"
                            aria-label="Название активности"
                            className="form-control form-control-sm bg-body-tertiary text-light border-secondary-subtle"
                            value={draft.title}
                            disabled={isSaving}
                            onChange={(e) =>
                              onActionDraftChange(act.id, {
                                ...draft,
                                title: e.target.value,
                              })
                            }
                          />
                        </div>
                        <div className="col-4">
                          <input
                            type="number"
                            aria-label="Очки активности"
                            className="form-control form-control-sm bg-body-tertiary text-light border-secondary-subtle"
                            style={{ fontVariantNumeric: "tabular-nums" }}
                            value={draft.points}
                            disabled={isSaving}
                            onChange={(e) =>
                              onActionDraftChange(act.id, {
                                ...draft,
                                points: Number(e.target.value) || 0,
                              })
                            }
                          />
                        </div>
                      </div>
                    )}
                  </div>
                );
              })}
            </div>
          )}
        </div>

        <div className="border-top border-secondary-subtle pt-2">
          <div
            className="small text-uppercase text-body-secondary mb-2"
            style={{ ...RUSSO_ONE_STYLE, fontVariantNumeric: "tabular-nums" }}
          >
            Матчи игры ({matches.length})
          </div>
          {matches.length === 0 ? (
            <div className="small text-body-secondary">Матчей пока нет.</div>
          ) : (
            <div className="d-grid gap-2">
              {matches.map((match) => {
                const score = scores[match.id] ?? {
                  a: match.team_a_score,
                  b: match.team_b_score,
                };
                const teamAName =
                  teamNames.get(match.team_a_id) ?? match.team_a_id;
                const teamBName =
                  teamNames.get(match.team_b_id) ?? match.team_b_id;
                const isEditing = Boolean(editingMatchIds[match.id]);
                const isMarkedDeleted = Boolean(deletedMatchIds[match.id]);

                return (
                  <div
                    key={match.id}
                    className={`border rounded-3 p-2 bg-dark ${
                      isMarkedDeleted
                        ? "border-danger opacity-75"
                        : "border-secondary-subtle"
                    }`}
                  >
                    <div className="d-flex justify-content-between align-items-center gap-2">
                      <div
                        className={`small min-w-0 flex-grow-1 text-truncate ${
                          isMarkedDeleted
                            ? "text-decoration-line-through text-danger"
                            : ""
                        }`}
                        style={{ fontVariantNumeric: "tabular-nums" }}
                      >
                        #{match.match_order}: {teamAName} — {teamBName} (
                        {score.a}:{score.b})
                        {isMarkedDeleted ? " · будет удалён" : ""}
                      </div>
                      <div className="d-flex gap-1 flex-shrink-0">
                        <button
                          type="button"
                          className={`btn btn-sm d-inline-flex align-items-center ${
                            isEditing && !isMarkedDeleted
                              ? ""
                              : "btn-outline-secondary"
                          }`}
                          style={
                            isEditing && !isMarkedDeleted
                              ? {
                                  backgroundColor: ACCENT_COLOR,
                                  borderColor: ACCENT_COLOR,
                                  color: DARK_INK_COLOR,
                                }
                              : undefined
                          }
                          title="Редактировать матч"
                          aria-label="Редактировать матч"
                          aria-pressed={isEditing && !isMarkedDeleted}
                          disabled={isSaving}
                          onClick={() => onToggleMatchEdit(match.id)}
                        >
                          <EditSvgIcon />
                        </button>
                        <button
                          type="button"
                          className={`btn btn-sm d-inline-flex align-items-center ${
                            isMarkedDeleted
                              ? "btn-danger"
                              : "btn-outline-danger"
                          }`}
                          title={
                            isMarkedDeleted
                              ? "Отменить удаление матча"
                              : "Удалить матч"
                          }
                          aria-label={
                            isMarkedDeleted
                              ? "Отменить удаление матча"
                              : "Удалить матч"
                          }
                          aria-pressed={isMarkedDeleted}
                          disabled={isSaving}
                          onClick={() => onToggleMatchDelete(match.id)}
                        >
                          <DeleteSvgIcon />
                        </button>
                      </div>
                    </div>

                    {isEditing && !isMarkedDeleted && (
                      <div className="d-flex gap-2 align-items-center mt-2">
                        <input
                          type="number"
                          min={0}
                          aria-label={`Счёт команды ${teamAName}`}
                          className="form-control form-control-sm bg-body-tertiary text-light border-secondary-subtle"
                          style={{ fontVariantNumeric: "tabular-nums" }}
                          value={score.a}
                          disabled={isSaving}
                          onChange={(e) =>
                            onMatchScoreChange(match.id, {
                              ...score,
                              a: Math.max(0, Number(e.target.value) || 0),
                            })
                          }
                        />
                        <span style={RUSSO_ONE_STYLE}>:</span>
                        <input
                          type="number"
                          min={0}
                          aria-label={`Счёт команды ${teamBName}`}
                          className="form-control form-control-sm bg-body-tertiary text-light border-secondary-subtle"
                          style={{ fontVariantNumeric: "tabular-nums" }}
                          value={score.b}
                          disabled={isSaving}
                          onChange={(e) =>
                            onMatchScoreChange(match.id, {
                              ...score,
                              b: Math.max(0, Number(e.target.value) || 0),
                            })
                          }
                        />
                      </div>
                    )}
                  </div>
                );
              })}
            </div>
          )}
        </div>

        <button
          type="submit"
          disabled={isSaving}
          className="btn w-100 py-2 text-uppercase mt-1"
          style={PRIMARY_BTN_STYLE}
        >
          {isSaving ? "Сохранение..." : "Сохранить"}
        </button>
      </div>
    </form>
  );
};
