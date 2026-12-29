import React, { useState } from "react";
import { ACCENT_COLOR, RUSSO_ONE_STYLE } from "../../pages/live_match/matchPage.types";
import {
  normalizePresetSettings,
  resolvePresetWildcardSlots,
  type PresetPolicySettings,
} from "../../features/presets/presets.api";

export interface PresetVenueOption {
  id: string;
  name: string;
}

export interface PresetDraft {
  name: string;
  venue_id: string;
  game_day_weekday: string;
  default_player_limit: string;
  default_entry_fee: string;
  default_start_time: string;
  default_end_time: string;
  organizer_name: string;
  payment_details: string;
  wildcard_slots: string;
  member_priority_window_hours: string;
  signup_deadline_hours: string;
  payment_deadline_hours: string;
  settings_base: PresetPolicySettings;
  is_default: boolean;
}

export interface PresetSavePayload {
  id: string | null;
  name: string;
  venue_id: string | null;
  game_day_weekday: number | null;
  default_player_limit: number;
  default_entry_fee: number;
  default_start_time: string;
  default_end_time: string;
  organizer_name: string;
  payment_details: string;
  settings: PresetPolicySettings;
  is_default: boolean;
}

interface ManagementPresetsCardProps {
  isManager: boolean;
  isLocked: boolean;
  presetId: string | null;
  presetRaw: Record<string, unknown> | null;
  presets: Array<Record<string, unknown>>;
  venues?: PresetVenueOption[];
  venuesLoading?: boolean;
  presetsLoading: boolean;
  onSelectPreset: (preset: Record<string, unknown>) => void;
  onSavePreset: (payload: PresetSavePayload) => Promise<void>;
  onDeletePreset: (presetId: string) => Promise<void>;
}

const WEEKDAY_LABELS: Record<number, string> = {
  0: "Пн",
  1: "Вт",
  2: "Ср",
  3: "Чт",
  4: "Пт",
  5: "Сб",
  6: "Вс",
};

const EMPTY_PRESET_DRAFT: PresetDraft = {
  name: "",
  venue_id: "",
  game_day_weekday: "",
  default_player_limit: "18",
  default_entry_fee: "0",
  default_start_time: "19:00",
  default_end_time: "22:00",
  organizer_name: "",
  payment_details: "",
  wildcard_slots: "0",
  member_priority_window_hours: "0",
  signup_deadline_hours: "0",
  payment_deadline_hours: "12",
  settings_base: normalizePresetSettings(null),
  is_default: false,
};

function readPresetField(
  preset: Record<string, unknown>,
  keys: string[],
  fallback: string
): string {
  for (const key of keys) {
    const val = preset[key];
    if (val !== undefined && val !== null && String(val).trim() !== "") {
      return String(val);
    }
  }
  return fallback;
}

function readPresetId(preset: Record<string, unknown>): string | null {
  const raw = preset.id ?? preset.preset_id ?? preset.presetId;
  if (raw === undefined || raw === null) return null;
  const normalized = String(raw).trim();
  return normalized !== "" ? normalized : null;
}

function readWeekday(preset: Record<string, unknown>): number | null {
  const raw = preset.game_day_weekday ?? preset.gameDayWeekday;
  if (typeof raw === "number" && Number.isInteger(raw) && raw >= 0 && raw <= 6) {
    return raw;
  }
  if (typeof raw === "string" && raw.trim() !== "") {
    const parsed = Number(raw);
    if (Number.isInteger(parsed) && parsed >= 0 && parsed <= 6) {
      return parsed;
    }
  }
  return null;
}

function readPresetSettings(preset: Record<string, unknown>): PresetPolicySettings {
  const rawSettings = preset.settings;
  if (rawSettings && typeof rawSettings === "object") {
    return normalizePresetSettings(rawSettings as PresetPolicySettings);
  }
  return normalizePresetSettings(null);
}

function buildSettingsFromDraft(draft: PresetDraft): PresetPolicySettings {
  return normalizePresetSettings({
    ...draft.settings_base,
    wildcard_slots: Math.max(0, Math.floor(Number(draft.wildcard_slots) || 0)),
    member_priority_window_hours: Math.max(
      0,
      Number(draft.member_priority_window_hours) || 0
    ),
    signup_deadline_hours: Math.max(0, Number(draft.signup_deadline_hours) || 0),
    payment_deadline_hours: Math.max(0, Number(draft.payment_deadline_hours) || 0),
  });
}

const PlusIcon: React.FC = () => (
  <svg
    width="16"
    height="16"
    viewBox="0 0 24 24"
    fill="none"
    stroke="currentColor"
    strokeWidth="2.2"
    aria-hidden="true"
  >
    <line x1="12" y1="5" x2="12" y2="19" />
    <line x1="5" y1="12" x2="19" y2="12" />
  </svg>
);

const SelectedCheckIcon: React.FC = () => (
  <svg
    width="16"
    height="16"
    viewBox="0 0 24 24"
    fill="none"
    stroke="currentColor"
    strokeWidth="2.4"
    aria-hidden="true"
  >
    <circle cx="12" cy="12" r="9" />
    <polyline points="8.5 12.5 11 15 16 9.5" />
  </svg>
);

const EditIcon: React.FC = () => (
  <svg
    width="15"
    height="15"
    viewBox="0 0 24 24"
    fill="none"
    stroke="currentColor"
    strokeWidth="2"
    aria-hidden="true"
  >
    <path d="M12 20h9" />
    <path d="M16.5 3.5a2.1 2.1 0 0 1 3 3L7 19l-4 1 1-4Z" />
  </svg>
);

const DeleteIcon: React.FC = () => (
  <svg
    width="15"
    height="15"
    viewBox="0 0 24 24"
    fill="none"
    stroke="currentColor"
    strokeWidth="2"
    aria-hidden="true"
  >
    <polyline points="3 6 5 6 21 6" />
    <path d="M19 6l-1 14H6L5 6" />
    <path d="M10 11v6" />
    <path d="M14 11v6" />
    <path d="M9 6V4h6v2" />
  </svg>
);

export const ManagementPresetsCard: React.FC<ManagementPresetsCardProps> = ({
  isManager,
  isLocked,
  presetId,
  presetRaw,
  presets,
  venues = [],
  venuesLoading = false,
  presetsLoading,
  onSelectPreset,
  onSavePreset,
  onDeletePreset,
}) => {
  const [editorOpen, setEditorOpen] = useState(false);
  const [editingId, setEditingId] = useState<string | null>(null);
  const [confirmDeleteId, setConfirmDeleteId] = useState<string | null>(null);
  const [draft, setDraft] = useState<PresetDraft>(EMPTY_PRESET_DRAFT);

  const venueNameById = new Map(venues.map((v) => [String(v.id), v.name]));

  const openNewEditor = () => {
    setConfirmDeleteId(null);
    setEditingId(null);
    setDraft({
      ...EMPTY_PRESET_DRAFT,
      venue_id: venues[0] ? String(venues[0].id) : "",
      settings_base: normalizePresetSettings(null),
      is_default: presets.length === 0,
    });
    setEditorOpen(true);
  };

  const openEditEditor = (preset: Record<string, unknown>) => {
    setConfirmDeleteId(null);
    const id = readPresetId(preset);
    const weekday = readWeekday(preset);
    const settings = readPresetSettings(preset);
    setEditingId(id);
    setDraft({
      name: readPresetField(preset, ["name", "title"], "Пресет"),
      venue_id: readPresetField(
        preset,
        ["venue_id", "default_venue_id", "venueId"],
        ""
      ),
      game_day_weekday: weekday === null ? "" : String(weekday),
      default_player_limit: readPresetField(
        preset,
        ["default_player_limit", "slots_count", "player_limit"],
        "18"
      ),
      default_entry_fee: readPresetField(
        preset,
        ["default_entry_fee", "price", "entry_fee"],
        "0"
      ),
      default_start_time: readPresetField(
        preset,
        ["default_start_time", "start_time"],
        "19:00"
      ).slice(0, 5),
      default_end_time: readPresetField(
        preset,
        ["default_end_time", "end_time"],
        "22:00"
      ).slice(0, 5),
      organizer_name: readPresetField(
        preset,
        ["organizer_name", "organizer"],
        ""
      ),
      payment_details: readPresetField(preset, ["payment_details"], ""),
      wildcard_slots: String(settings.wildcard_slots ?? 0),
      member_priority_window_hours: String(
        settings.member_priority_window_hours ?? 0
      ),
      signup_deadline_hours: String(settings.signup_deadline_hours ?? 0),
      payment_deadline_hours: String(settings.payment_deadline_hours ?? 12),
      settings_base: settings,
      is_default: Boolean(preset.is_default),
    });
    setEditorOpen(true);
  };

  const handleSaveDraft = async () => {
    if (isLocked) return;
    const parsedWeekday =
      draft.game_day_weekday === "" ? null : Number(draft.game_day_weekday);
    await onSavePreset({
      id: editingId,
      name: draft.name.trim() || "Основной пресет",
      venue_id: draft.venue_id.trim() || null,
      game_day_weekday:
        parsedWeekday !== null &&
        Number.isInteger(parsedWeekday) &&
        parsedWeekday >= 0 &&
        parsedWeekday <= 6
          ? parsedWeekday
          : null,
      default_player_limit: Math.max(1, Number(draft.default_player_limit) || 18),
      default_entry_fee: Math.max(0, Number(draft.default_entry_fee) || 0),
      default_start_time: draft.default_start_time || "19:00",
      default_end_time: draft.default_end_time || "22:00",
      organizer_name: draft.organizer_name.trim(),
      payment_details: draft.payment_details.trim(),
      settings: buildSettingsFromDraft(draft),
      is_default: draft.is_default,
    });
    setEditorOpen(false);
    setEditingId(null);
  };

  const activePresetRecord =
    presetRaw ??
    presets.find((item) => readPresetId(item) === String(presetId)) ??
    null;

  return (
    <div className="card bg-body-tertiary border border-secondary-subtle rounded-3 p-3">
      <div className="d-flex justify-content-between align-items-center gap-2 mb-3">
        <div
          className="small text-uppercase"
          style={{ ...RUSSO_ONE_STYLE, color: ACCENT_COLOR }}
        >
          Предустановки
        </div>
        {isManager && (
          <button
            type="button"
            className="btn btn-sm btn-outline-light d-inline-flex align-items-center justify-content-center"
            disabled={isLocked}
            aria-label="Добавить предустановку"
            title="Добавить предустановку"
            onClick={openNewEditor}
          >
            <PlusIcon />
          </button>
        )}
      </div>

      {presetsLoading ? (
        <div className="d-flex align-items-center gap-2 text-body-secondary small py-2">
          <span
            className="spinner-border spinner-border-sm"
            style={{ color: ACCENT_COLOR }}
          />
          <span>Загрузка предустановок...</span>
        </div>
      ) : presets.length === 0 ? (
        <div className="small text-body-secondary">
          {activePresetRecord
            ? `Активна: ${readPresetField(activePresetRecord, ["name", "title"], "Основной пресет")}`
            : "Предустановки пока не созданы. При сохранении настроек будет использован основной пресет."}
        </div>
      ) : (
        <div className="d-grid gap-2">
          {presets.map((item, idx) => {
            const rawId = readPresetId(item);
            const itemId = rawId ?? `preset-${idx}`;
            const isActive =
              presetId !== null && rawId !== null && rawId === String(presetId);
            const isDefault = Boolean(item.is_default);
            const title = readPresetField(item, ["name", "title"], "Пресет");
            const venueId = readPresetField(
              item,
              ["venue_id", "default_venue_id", "venueId"],
              ""
            );
            const venueLabel =
              venueNameById.get(venueId) ??
              readPresetField(item, ["venue_name"], "");
            const weekday = readWeekday(item);
            const start = readPresetField(
              item,
              ["default_start_time", "start_time"],
              "19:00"
            ).slice(0, 5);
            const end = readPresetField(
              item,
              ["default_end_time", "end_time"],
              "22:00"
            ).slice(0, 5);
            const limit = readPresetField(
              item,
              ["default_player_limit", "slots_count", "player_limit"],
              "18"
            );
            const fee = readPresetField(
              item,
              ["default_entry_fee", "price", "entry_fee"],
              "0"
            );
            const itemSettings = readPresetSettings(item);
            const wildcardCount = resolvePresetWildcardSlots({
              default_player_limit: Number(limit) || 18,
              settings: itemSettings,
            });

            return (
              <div
                key={itemId}
                className={`border rounded-2 p-2 d-flex flex-wrap align-items-center justify-content-between gap-2 ${
                  isActive
                    ? "border-primary bg-dark"
                    : "border-secondary-subtle bg-dark bg-opacity-50"
                }`}
              >
                <div className="min-w-0">
                  <div className="small fw-semibold d-flex align-items-center gap-2 flex-wrap">
                    <span className="text-truncate">{title}</span>
                    {isDefault && (
                      <span className="badge text-bg-success">
                        По умолчанию
                      </span>
                    )}
                    {wildcardCount > 0 && (
                      <span className="badge text-bg-warning">
                        WC: {wildcardCount}
                      </span>
                    )}
                  </div>
                  <div
                    className="small text-body-secondary"
                    style={{ fontVariantNumeric: "tabular-nums" }}
                  >
                    {weekday !== null ? `${WEEKDAY_LABELS[weekday]} · ` : ""}
                    {start}–{end} · {limit} мест · {fee}
                    {venueLabel ? ` · ${venueLabel}` : ""}
                  </div>
                </div>

                {isManager && (
                  <div className="d-flex align-items-center gap-1 flex-shrink-0">
                    {isActive ? (
                      <span
                        className="d-inline-flex align-items-center justify-content-center px-1 text-primary"
                        aria-label="Выбрана"
                        title="Выбрана"
                      >
                        <SelectedCheckIcon />
                      </span>
                    ) : (
                      <button
                        type="button"
                        className="btn btn-sm btn-outline-light"
                        disabled={isLocked}
                        onClick={() => onSelectPreset(item)}
                      >
                        Выбрать
                      </button>
                    )}

                    <button
                      type="button"
                      className="btn btn-sm btn-outline-secondary text-light d-inline-flex align-items-center justify-content-center"
                      disabled={isLocked}
                      aria-label={`Изменить предустановку ${title}`}
                      title="Изменить"
                      onClick={() => openEditEditor(item)}
                    >
                      <EditIcon />
                    </button>

                    {!isDefault && (
                      <button
                        type="button"
                        className="btn btn-sm btn-outline-success"
                        disabled={isLocked}
                        onClick={() =>
                          void onSavePreset({
                            id: rawId,
                            name: title,
                            venue_id: venueId || null,
                            game_day_weekday: weekday,
                            default_player_limit: Math.max(
                              1,
                              Number(limit) || 18
                            ),
                            default_entry_fee: Math.max(0, Number(fee) || 0),
                            default_start_time: start,
                            default_end_time: end,
                            organizer_name: readPresetField(
                              item,
                              ["organizer_name", "organizer"],
                              ""
                            ),
                            payment_details: readPresetField(
                              item,
                              ["payment_details"],
                              ""
                            ),
                            settings: itemSettings,
                            is_default: true,
                          })
                        }
                      >
                        По умолч.
                      </button>
                    )}

                    {rawId !== null &&
                      (confirmDeleteId === rawId ? (
                        <div className="d-inline-flex align-items-center gap-1">
                          <button
                            type="button"
                            className="btn btn-sm btn-danger"
                            disabled={isLocked}
                            onClick={() => {
                              setConfirmDeleteId(null);
                              if (editingId === rawId) {
                                setEditorOpen(false);
                                setEditingId(null);
                              }
                              void onDeletePreset(rawId);
                            }}
                          >
                            Да
                          </button>
                          <button
                            type="button"
                            className="btn btn-sm btn-outline-secondary text-light"
                            disabled={isLocked}
                            onClick={() => setConfirmDeleteId(null)}
                          >
                            Нет
                          </button>
                        </div>
                      ) : (
                        <button
                          type="button"
                          className="btn btn-sm btn-outline-danger d-inline-flex align-items-center justify-content-center"
                          disabled={isLocked}
                          aria-label={`Удалить предустановку ${title}`}
                          title="Удалить"
                          onClick={() => setConfirmDeleteId(rawId)}
                        >
                          <DeleteIcon />
                        </button>
                      ))}
                  </div>
                )}
              </div>
            );
          })}
        </div>
      )}

      {editorOpen && isManager && (
        <div className="border border-secondary rounded-2 p-3 mt-3 bg-dark d-grid gap-2">
          <div className="small fw-semibold">
            {editingId ? "Редактирование предустановки" : "Новая предустановка"}
          </div>

          <div>
            <label className="form-label small mb-1">Название</label>
            <input
              type="text"
              className="form-control form-control-sm bg-body-tertiary text-light border-secondary"
              value={draft.name}
              disabled={isLocked}
              onChange={(e) =>
                setDraft((prev) => ({ ...prev, name: e.target.value }))
              }
            />
          </div>

          <div className="row g-2">
            <div className="col-6">
              <label className="form-label small mb-1">Площадка</label>
              <select
                className="form-select form-select-sm bg-body-tertiary text-light border-secondary"
                value={draft.venue_id}
                disabled={isLocked || venuesLoading}
                onChange={(e) =>
                  setDraft((prev) => ({ ...prev, venue_id: e.target.value }))
                }
              >
                <option value="">
                  {venuesLoading
                    ? "Загрузка площадок..."
                    : venues.length === 0
                      ? "Нет площадок в группе"
                      : "Не выбрана"}
                </option>
                {venues.map((venue) => (
                  <option key={venue.id} value={String(venue.id)}>
                    {venue.name}
                  </option>
                ))}
              </select>
            </div>

            <div className="col-6">
              <label className="form-label small mb-1">День игры</label>
              <select
                className="form-select form-select-sm bg-body-tertiary text-light border-secondary"
                value={draft.game_day_weekday}
                disabled={isLocked}
                onChange={(e) =>
                  setDraft((prev) => ({
                    ...prev,
                    game_day_weekday: e.target.value,
                  }))
                }
              >
                <option value="">Не задан</option>
                <option value="0">Понедельник</option>
                <option value="1">Вторник</option>
                <option value="2">Среда</option>
                <option value="3">Четверг</option>
                <option value="4">Пятница</option>
                <option value="5">Суббота</option>
                <option value="6">Воскресенье</option>
              </select>
            </div>

            <div className="col-6">
              <label className="form-label small mb-1">Начало</label>
              <input
                type="time"
                className="form-control form-control-sm bg-body-tertiary text-light border-secondary"
                value={draft.default_start_time}
                disabled={isLocked}
                onChange={(e) =>
                  setDraft((prev) => ({
                    ...prev,
                    default_start_time: e.target.value,
                  }))
                }
              />
            </div>
            <div className="col-6">
              <label className="form-label small mb-1">Конец</label>
              <input
                type="time"
                className="form-control form-control-sm bg-body-tertiary text-light border-secondary"
                value={draft.default_end_time}
                disabled={isLocked}
                onChange={(e) =>
                  setDraft((prev) => ({
                    ...prev,
                    default_end_time: e.target.value,
                  }))
                }
              />
            </div>
            <div className="col-6">
              <label className="form-label small mb-1">Лимит мест</label>
              <input
                type="number"
                min={1}
                className="form-control form-control-sm bg-body-tertiary text-light border-secondary"
                value={draft.default_player_limit}
                disabled={isLocked}
                onChange={(e) =>
                  setDraft((prev) => ({
                    ...prev,
                    default_player_limit: e.target.value,
                  }))
                }
              />
            </div>
            <div className="col-6">
              <label className="form-label small mb-1">Взнос</label>
              <input
                type="number"
                min={0}
                className="form-control form-control-sm bg-body-tertiary text-light border-secondary"
                value={draft.default_entry_fee}
                disabled={isLocked}
                onChange={(e) =>
                  setDraft((prev) => ({
                    ...prev,
                    default_entry_fee: e.target.value,
                  }))
                }
              />
            </div>
          </div>

          <div className="border-top border-secondary-subtle pt-2">
            <div className="small text-body-secondary mb-1">
              Переопределение политик записи и оплаты
            </div>
            <div className="row g-2">
              <div className="col-6">
                <label className="form-label small mb-1">Wild Card слотов</label>
                <input
                  type="number"
                  min={0}
                  className="form-control form-control-sm bg-body-tertiary text-light border-secondary"
                  value={draft.wildcard_slots}
                  disabled={isLocked}
                  onChange={(e) =>
                    setDraft((prev) => ({
                      ...prev,
                      wildcard_slots: e.target.value,
                    }))
                  }
                />
              </div>
              <div className="col-6">
                <label className="form-label small mb-1">Дедлайн оплаты (ч)</label>
                <input
                  type="number"
                  min={0}
                  className="form-control form-control-sm bg-body-tertiary text-light border-secondary"
                  value={draft.payment_deadline_hours}
                  disabled={isLocked}
                  onChange={(e) =>
                    setDraft((prev) => ({
                      ...prev,
                      payment_deadline_hours: e.target.value,
                    }))
                  }
                />
              </div>
              <div className="col-6">
                <label className="form-label small mb-1">Приоритет своих (ч)</label>
                <input
                  type="number"
                  min={0}
                  className="form-control form-control-sm bg-body-tertiary text-light border-secondary"
                  value={draft.member_priority_window_hours}
                  disabled={isLocked}
                  onChange={(e) =>
                    setDraft((prev) => ({
                      ...prev,
                      member_priority_window_hours: e.target.value,
                    }))
                  }
                />
              </div>
              <div className="col-6">
                <label className="form-label small mb-1">Дедлайн записи (ч)</label>
                <input
                  type="number"
                  min={0}
                  className="form-control form-control-sm bg-body-tertiary text-light border-secondary"
                  value={draft.signup_deadline_hours}
                  disabled={isLocked}
                  onChange={(e) =>
                    setDraft((prev) => ({
                      ...prev,
                      signup_deadline_hours: e.target.value,
                    }))
                  }
                />
              </div>
            </div>
          </div>

          <div>
            <label className="form-label small mb-1">Организатор</label>
            <input
              type="text"
              className="form-control form-control-sm bg-body-tertiary text-light border-secondary"
              value={draft.organizer_name}
              disabled={isLocked}
              onChange={(e) =>
                setDraft((prev) => ({ ...prev, organizer_name: e.target.value }))
              }
            />
          </div>

          <div>
            <label className="form-label small mb-1">Реквизиты</label>
            <input
              type="text"
              className="form-control form-control-sm bg-body-tertiary text-light border-secondary"
              value={draft.payment_details}
              disabled={isLocked}
              onChange={(e) =>
                setDraft((prev) => ({ ...prev, payment_details: e.target.value }))
              }
            />
          </div>

          <div className="form-check form-switch m-0">
            <input
              id="preset-draft-default"
              type="checkbox"
              className="form-check-input"
              disabled={isLocked}
              checked={draft.is_default}
              onChange={(e) =>
                setDraft((prev) => ({ ...prev, is_default: e.target.checked }))
              }
            />
            <label
              htmlFor="preset-draft-default"
              className="form-check-label small"
            >
              Сделать предустановкой по умолчанию
            </label>
          </div>

          <div className="d-flex gap-2 pt-1">
            <button
              type="button"
              className="btn btn-sm btn-primary"
              disabled={isLocked}
              onClick={() => void handleSaveDraft()}
            >
              Сохранить пресет
            </button>
            <button
              type="button"
              className="btn btn-sm btn-outline-secondary text-light"
              disabled={isLocked}
              onClick={() => {
                setEditorOpen(false);
                setEditingId(null);
              }}
            >
              Отмена
            </button>
          </div>
        </div>
      )}
    </div>
  );
};
