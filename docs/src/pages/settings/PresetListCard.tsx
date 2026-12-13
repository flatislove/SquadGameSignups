import React from "react";
import type { CommunityPreset } from "../../features/presets/presets.api";
import type { Venue } from "../../features/venues/venues.api";
import {
  ACCENT_COLOR,
  DARK_INK_COLOR,
  RUSSO_ONE_STYLE,
} from "../../pages/live_match/matchPage.types";
import { normalizeTimeInput, resolveVenueName } from "./presets.helpers";

interface PresetListCardProps {
  presets: CommunityPreset[];
  venuesById: Map<string, Venue>;
  allVenues: Venue[];
  editingPresetId: string | null;
  confirmDeleteId: string | null;
  deletingPresetId: string | null;
  isManager: boolean;
  isBusy: boolean;
  onSelectEdit: (preset: CommunityPreset) => void;
  onRequestDelete: (presetId: string) => void;
  onConfirmDelete: (presetId: string) => void;
  onCancelDelete: () => void;
}

const WEEKDAY_LABELS: Record<number, string> = {
  0: "Понедельник",
  1: "Вторник",
  2: "Среда",
  3: "Четверг",
  4: "Пятница",
  5: "Суббота",
  6: "Воскресенье",
};

const EditIcon: React.FC = () => (
  <svg
    width="16"
    height="16"
    viewBox="0 0 24 24"
    fill="none"
    stroke="currentColor"
    strokeWidth="2.4"
    strokeLinecap="round"
    strokeLinejoin="round"
    aria-hidden="true"
  >
    <path d="M12 20h9" />
    <path d="M16.5 3.5a2.121 2.121 0 0 1 3 3L7 19l-4 1 1-4L16.5 3.5z" />
  </svg>
);

const DeleteIcon: React.FC = () => (
  <svg
    width="16"
    height="16"
    viewBox="0 0 24 24"
    fill="none"
    stroke="currentColor"
    strokeWidth="2.4"
    strokeLinecap="round"
    strokeLinejoin="round"
    aria-hidden="true"
  >
    <polyline points="3 6 5 6 21 6" />
    <path d="M19 6l-1 14a2 2 0 0 1-2 2H8a2 2 0 0 1-2-2L5 6" />
    <path d="M10 11v6" />
    <path d="M14 11v6" />
    <path d="M9 6V4a1 1 0 0 1 1-1h4a1 1 0 0 1 1 1v2" />
  </svg>
);

type PresetWithExtras = CommunityPreset & {
  game_day_weekday?: number | null;
  use_scoreboard?: boolean;
  settings?: Record<string, unknown> | null;
};

function resolvePresetWeekdayLabel(preset: CommunityPreset): string | null {
  const rec = preset as PresetWithExtras;
  const settings =
    rec.settings && typeof rec.settings === "object"
      ? rec.settings
      : undefined;
  const raw = rec.game_day_weekday ?? settings?.game_day_weekday;
  if (typeof raw === "number" && Number.isInteger(raw) && raw in WEEKDAY_LABELS) {
    return WEEKDAY_LABELS[raw];
  }
  return null;
}

function resolvePresetUseScoreboard(preset: CommunityPreset): boolean {
  const rec = preset as PresetWithExtras;
  const settings =
    rec.settings && typeof rec.settings === "object"
      ? rec.settings
      : undefined;
  return Boolean(rec.use_scoreboard ?? settings?.use_scoreboard);
}

export const PresetListCard: React.FC<PresetListCardProps> = ({
  presets,
  venuesById,
  allVenues,
  editingPresetId,
  confirmDeleteId,
  deletingPresetId,
  isManager,
  isBusy,
  onSelectEdit,
  onRequestDelete,
  onConfirmDelete,
  onCancelDelete,
}) => {
  return (
    <div className="mt-2">
      <div
        className="small text-uppercase text-body-secondary mb-2"
        style={{ ...RUSSO_ONE_STYLE, fontVariantNumeric: "tabular-nums" }}
      >
        Сохранённые конфигурации ({presets.length})
      </div>

      {presets.length === 0 ? (
        <div className="card bg-body-tertiary border border-secondary-subtle rounded-3 p-3 small text-body-secondary">
          Конфигураций пока нет. Нажмите «Добавить», чтобы создать первую предустановку.
        </div>
      ) : (
        <div className="d-grid gap-2">
          {presets.map((preset) => {
            const venueName = resolveVenueName(
              preset.default_venue_id,
              venuesById,
              allVenues,
            );
            const startFormatted = normalizeTimeInput(
              preset.default_start_time,
              "19:00",
            );
            const endFormatted = normalizeTimeInput(
              preset.default_end_time,
              "22:00",
            );
            const weekdayLabel = resolvePresetWeekdayLabel(preset);
            const usesScoreboard = resolvePresetUseScoreboard(preset);
            const isSelected = editingPresetId === preset.id;
            const isConfirmingDelete = confirmDeleteId === preset.id;
            const isDeletingThis = deletingPresetId === preset.id;

            return (
              <div
                key={preset.id}
                className={`card bg-body-tertiary rounded-3 p-3 ${
                  isSelected ? "border-info" : "border-secondary-subtle"
                }`}
              >
                <div className="d-flex align-items-start justify-content-between gap-2">
                  <div>
                    <div className="d-flex align-items-center gap-2 flex-wrap">
                      <span className="text-uppercase" style={RUSSO_ONE_STYLE}>
                        {preset.name || "Без названия"}
                      </span>
                      {preset.is_default && (
                        <span
                          className="badge border text-uppercase"
                          style={{
                            ...RUSSO_ONE_STYLE,
                            backgroundColor: ACCENT_COLOR,
                            borderColor: DARK_INK_COLOR,
                            color: DARK_INK_COLOR,
                          }}
                        >
                          По умолчанию
                        </span>
                      )}
                      {usesScoreboard && (
                        <span className="badge text-bg-dark border border-secondary-subtle text-uppercase">
                          Табло
                        </span>
                      )}
                    </div>
                    <div
                      className="small text-body-secondary mt-1"
                      style={{ fontVariantNumeric: "tabular-nums" }}
                    >
                      Площадка: {venueName}
                      {weekdayLabel ? ` · День недели: ${weekdayLabel}` : ""} · Время начала: {startFormatted} · Время окончания: {endFormatted} · Стоимость: {preset.default_entry_fee} · Лимит игроков: {preset.default_player_limit}
                    </div>
                    {(preset.organizer_name || preset.payment_details) && (
                      <div className="small text-body-secondary">
                        {preset.organizer_name
                          ? `Организатор: ${preset.organizer_name}`
                          : ""}
                        {preset.organizer_name && preset.payment_details
                          ? " · "
                          : ""}
                        {preset.payment_details
                          ? `Реквизиты: ${preset.payment_details}`
                          : ""}
                      </div>
                    )}
                  </div>

                  {isManager && (
                    <div className="d-flex gap-1 flex-shrink-0">
                      <button
                        type="button"
                        className="btn btn-sm d-inline-flex align-items-center justify-content-center p-2"
                        style={{
                          backgroundColor: ACCENT_COLOR,
                          borderColor: ACCENT_COLOR,
                          color: DARK_INK_COLOR,
                        }}
                        title="Редактировать"
                        aria-label="Редактировать"
                        disabled={isBusy}
                        onClick={() => onSelectEdit(preset)}
                      >
                        <EditIcon />
                      </button>
                      <button
                        type="button"
                        className="btn btn-sm btn-danger d-inline-flex align-items-center justify-content-center p-2"
                        title="Удалить"
                        aria-label="Удалить"
                        aria-expanded={isConfirmingDelete}
                        disabled={isBusy}
                        onClick={() => onRequestDelete(preset.id)}
                      >
                        {isDeletingThis ? (
                          <span
                            className="spinner-border spinner-border-sm"
                            role="status"
                            aria-label="Удаление"
                          />
                        ) : (
                          <DeleteIcon />
                        )}
                      </button>
                    </div>
                  )}
                </div>

                {isManager && isConfirmingDelete && (
                  <div
                    role="group"
                    aria-label={`Подтверждение удаления конфигурации ${preset.name || "Без названия"}`}
                    className="mt-2 pt-2 border-top border-secondary-subtle d-flex align-items-center justify-content-between gap-2 flex-wrap"
                  >
                    <span className="small text-warning">
                      Подтвердите удаление конфигурации «{preset.name || "Без названия"}»?
                    </span>
                    <div className="d-flex gap-2">
                      <button
                        type="button"
                        className="btn btn-sm btn-danger text-uppercase"
                        style={RUSSO_ONE_STYLE}
                        disabled={isBusy}
                        onClick={() => onConfirmDelete(preset.id)}
                      >
                        {isDeletingThis ? "Удаление..." : "Подтвердить"}
                      </button>
                      <button
                        type="button"
                        className="btn btn-sm btn-outline-secondary text-uppercase"
                        style={RUSSO_ONE_STYLE}
                        disabled={isBusy}
                        onClick={onCancelDelete}
                      >
                        Отмена
                      </button>
                    </div>
                  </div>
                )}
              </div>
            );
          })}
        </div>
      )}
    </div>
  );
};
