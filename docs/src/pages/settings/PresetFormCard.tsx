import React, { useEffect } from "react";
import type { Venue } from "../../features/venues/venues.api";
import {
  ACCENT_COLOR,
  DARK_INK_COLOR,
  PRIMARY_BTN_STYLE,
  RUSSO_ONE_STYLE,
} from "../../pages/live_match/matchPage.types";
import type { PresetFormState } from "./presets.helpers";

export type PresetFormCardState = PresetFormState & {
  game_day_weekday?: number | null;
  use_scoreboard?: boolean;
};

interface PresetFormCardProps {
  form: PresetFormCardState;
  venues: Venue[];
  venuesLoading: boolean;
  isManager: boolean;
  hasToken: boolean;
  isSaving: boolean;
  isEditing: boolean;
  onChange: (next: PresetFormCardState) => void;
  onSubmit: (e: React.FormEvent) => void;
  onClose?: () => void;
}

const WEEKDAY_OPTIONS = [
  { value: "", label: "Не задан" },
  { value: "0", label: "Понедельник" },
  { value: "1", label: "Вторник" },
  { value: "2", label: "Среда" },
  { value: "3", label: "Четверг" },
  { value: "4", label: "Пятница" },
  { value: "5", label: "Суббота" },
  { value: "6", label: "Воскресенье" },
];

const parseTimeToMinutes = (value: string): number | null => {
  const match = /^(\d{2}):(\d{2})$/.exec(value.trim());
  if (!match) return null;
  const hours = Number(match[1]);
  const minutes = Number(match[2]);
  if (hours < 0 || hours > 23 || minutes < 0 || minutes > 59) return null;
  return hours * 60 + minutes;
};

export const PresetFormCard: React.FC<PresetFormCardProps> = ({
  form,
  venues,
  venuesLoading,
  isManager,
  hasToken,
  isSaving,
  isEditing,
  onChange,
  onSubmit,
  onClose,
}) => {
  const disabled = !isManager || isSaving || !hasToken;
  const weekdayValue =
    form.game_day_weekday === null || form.game_day_weekday === undefined
      ? ""
      : String(form.game_day_weekday);
  const useScoreboardValue = Boolean(form.use_scoreboard);

  const startMinutes = parseTimeToMinutes(form.default_start_time);
  const endMinutes = parseTimeToMinutes(form.default_end_time);
  const hasInvalidTimeRange =
    startMinutes !== null && endMinutes !== null && endMinutes <= startMinutes;

  useEffect(() => {
    if (!onClose) return;
    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key === "Escape" && !isSaving) {
        onClose();
      }
    };
    window.addEventListener("keydown", handleKeyDown);
    return () => window.removeEventListener("keydown", handleKeyDown);
  }, [onClose, isSaving]);

  return (
    <form onSubmit={onSubmit} className="d-grid gap-3">
      <div className="card bg-dark text-light border border-secondary-subtle rounded-3 shadow p-3">
        <div className="d-flex align-items-center justify-content-between gap-2 mb-3">
          <h2
            id="presetFormModalTitle"
            className="h6 text-uppercase m-0"
            style={{ ...RUSSO_ONE_STYLE, color: ACCENT_COLOR }}
          >
            {isEditing
              ? "Редактировать конфигурацию"
              : "Добавить конфигурацию"}
          </h2>
          {onClose && (
            <button
              type="button"
              className="btn-close btn-close-white"
              aria-label="Закрыть"
              disabled={isSaving}
              onClick={onClose}
            />
          )}
        </div>

        <div className="d-grid gap-2">
          <div>
            <label htmlFor="presetName" className="form-label small mb-1">
              Название пресета
            </label>
            <input
              id="presetName"
              type="text"
              maxLength={120}
              placeholder="Например: Вечерний волейбол"
              className="form-control form-control-sm bg-body-tertiary text-light border-secondary-subtle"
              disabled={disabled}
              value={form.name}
              onChange={(e) => onChange({ ...form, name: e.target.value })}
            />
          </div>

          <div>
            <label htmlFor="presetVenue" className="form-label small mb-1">
              Площадка
            </label>
            <select
              id="presetVenue"
              className="form-select form-select-sm bg-body-tertiary text-light border-secondary-subtle"
              disabled={disabled || venuesLoading}
              value={form.default_venue_id}
              onChange={(e) =>
                onChange({ ...form, default_venue_id: e.target.value })
              }
            >
              <option value="">Не выбрана</option>
              {venues.map((venue) => (
                <option key={venue.id} value={venue.id}>
                  {venue.name}
                </option>
              ))}
            </select>
          </div>

          <div>
            <label htmlFor="presetWeekday" className="form-label small mb-1">
              День недели
            </label>
            <select
              id="presetWeekday"
              className="form-select form-select-sm bg-body-tertiary text-light border-secondary-subtle"
              disabled={disabled}
              value={weekdayValue}
              onChange={(e) =>
                onChange({
                  ...form,
                  game_day_weekday:
                    e.target.value === "" ? null : Number(e.target.value),
                })
              }
            >
              {WEEKDAY_OPTIONS.map((opt) => (
                <option key={opt.value} value={opt.value}>
                  {opt.label}
                </option>
              ))}
            </select>
          </div>

          <div className="row g-2">
            <div className="col-6">
              <label htmlFor="presetStartTime" className="form-label small mb-1">
                Время начала
              </label>
              <input
                id="presetStartTime"
                type="time"
                className={`form-control form-control-sm bg-body-tertiary text-light border-secondary-subtle ${
                  hasInvalidTimeRange ? "is-invalid" : ""
                }`}
                style={{ fontVariantNumeric: "tabular-nums" }}
                disabled={disabled}
                value={form.default_start_time}
                onChange={(e) =>
                  onChange({ ...form, default_start_time: e.target.value })
                }
              />
            </div>
            <div className="col-6">
              <label htmlFor="presetEndTime" className="form-label small mb-1">
                Время окончания
              </label>
              <input
                id="presetEndTime"
                type="time"
                className={`form-control form-control-sm bg-body-tertiary text-light border-secondary-subtle ${
                  hasInvalidTimeRange ? "is-invalid" : ""
                }`}
                style={{ fontVariantNumeric: "tabular-nums" }}
                disabled={disabled}
                value={form.default_end_time}
                onChange={(e) =>
                  onChange({ ...form, default_end_time: e.target.value })
                }
              />
            </div>
            {hasInvalidTimeRange && (
              <div className="col-12">
                <div className="invalid-feedback d-block">
                  Время окончания должно быть позже времени начала.
                </div>
              </div>
            )}
          </div>

          <div className="row g-2">
            <div className="col-6">
              <label htmlFor="presetEntryFee" className="form-label small mb-1">
                Стоимость
              </label>
              <input
                id="presetEntryFee"
                type="number"
                min={0}
                step="0.01"
                className="form-control form-control-sm bg-body-tertiary text-light border-secondary-subtle"
                style={{ fontVariantNumeric: "tabular-nums" }}
                disabled={disabled}
                value={form.default_entry_fee}
                onChange={(e) =>
                  onChange({ ...form, default_entry_fee: e.target.value })
                }
              />
            </div>
            <div className="col-6">
              <label
                htmlFor="presetPlayerLimit"
                className="form-label small mb-1"
              >
                Лимит игроков
              </label>
              <input
                id="presetPlayerLimit"
                type="number"
                min={1}
                max={100}
                className="form-control form-control-sm bg-body-tertiary text-light border-secondary-subtle"
                style={{ fontVariantNumeric: "tabular-nums" }}
                disabled={disabled}
                value={form.default_player_limit}
                onChange={(e) =>
                  onChange({ ...form, default_player_limit: e.target.value })
                }
              />
            </div>
          </div>

          <div>
            <label htmlFor="presetOrganizer" className="form-label small mb-1">
              Организатор
            </label>
            <input
              id="presetOrganizer"
              type="text"
              className="form-control form-control-sm bg-body-tertiary text-light border-secondary-subtle"
              disabled={disabled}
              value={form.organizer_name}
              onChange={(e) =>
                onChange({ ...form, organizer_name: e.target.value })
              }
            />
          </div>

          <div>
            <label
              htmlFor="presetPaymentDetails"
              className="form-label small mb-1"
            >
              Реквизиты
            </label>
            <input
              id="presetPaymentDetails"
              type="text"
              className="form-control form-control-sm bg-body-tertiary text-light border-secondary-subtle"
              disabled={disabled}
              value={form.payment_details}
              onChange={(e) =>
                onChange({ ...form, payment_details: e.target.value })
              }
            />
          </div>

          <div className="form-check form-switch pt-1 d-flex align-items-center gap-2 ps-5">
            <input
              id="preset-use-scoreboard"
              type="checkbox"
              role="switch"
              className="form-check-input ms-0"
              style={{
                width: "2.4em",
                height: "1.25em",
                cursor: !disabled ? "pointer" : "default",
                backgroundColor: useScoreboardValue ? ACCENT_COLOR : "#2b3035",
                borderColor: useScoreboardValue ? DARK_INK_COLOR : "#6c757d",
              }}
              disabled={disabled}
              checked={useScoreboardValue}
              onChange={(e) =>
                onChange({
                  ...form,
                  use_scoreboard: e.target.checked,
                })
              }
            />
            <label
              htmlFor="preset-use-scoreboard"
              className="form-check-label small"
              style={{ cursor: !disabled ? "pointer" : "default" }}
            >
              Использовать табло
            </label>
          </div>

          <div className="form-check form-switch pt-1 d-flex align-items-center gap-2 ps-5">
            <input
              id="preset-is-default"
              type="checkbox"
              role="switch"
              className="form-check-input ms-0"
              style={{
                width: "2.4em",
                height: "1.25em",
                cursor: !disabled ? "pointer" : "default",
                backgroundColor: form.is_default ? ACCENT_COLOR : "#2b3035",
                borderColor: form.is_default ? DARK_INK_COLOR : "#6c757d",
              }}
              disabled={disabled}
              checked={form.is_default}
              onChange={(e) =>
                onChange({ ...form, is_default: e.target.checked })
              }
            />
            <label
              htmlFor="preset-is-default"
              className="form-check-label small"
              style={{ cursor: !disabled ? "pointer" : "default" }}
            >
              Использовать по умолчанию
            </label>
          </div>
        </div>
      </div>

      <button
        type="submit"
        disabled={isSaving || !isManager || !hasToken}
        className="btn w-100 py-2 text-uppercase"
        style={PRIMARY_BTN_STYLE}
      >
        {isSaving
          ? "Сохранение..."
          : isEditing
            ? "Обновить конфигурацию"
            : "Сохранить конфигурацию"}
      </button>
    </form>
  );
};
