import React, { useState } from "react";
import { ACCENT_COLOR, RUSSO_ONE_STYLE } from "../../pages/live_match/matchPage.types";

export interface PresetDraft {
  name: string;
  default_player_limit: string;
  default_entry_fee: string;
  default_start_time: string;
  default_end_time: string;
  organizer_name: string;
  payment_details: string;
  is_default: boolean;
}

export interface PresetSavePayload {
  id: string | null;
  name: string;
  default_player_limit: number;
  default_entry_fee: number;
  default_start_time: string;
  default_end_time: string;
  organizer_name: string;
  payment_details: string;
  is_default: boolean;
}

interface ManagementPresetsCardProps {
  isManager: boolean;
  isLocked: boolean;
  presetId: string | null;
  presetRaw: Record<string, unknown> | null;
  presets: Array<Record<string, unknown>>;
  presetsLoading: boolean;
  onSelectPreset: (preset: Record<string, unknown>) => void;
  onSavePreset: (payload: PresetSavePayload) => Promise<void>;
  onDeletePreset: (presetId: string) => Promise<void>;
}

const EMPTY_PRESET_DRAFT: PresetDraft = {
  name: "",
  default_player_limit: "18",
  default_entry_fee: "0",
  default_start_time: "19:00",
  default_end_time: "22:00",
  organizer_name: "",
  payment_details: "",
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

export const ManagementPresetsCard: React.FC<ManagementPresetsCardProps> = ({
  isManager,
  isLocked,
  presetId,
  presetRaw,
  presets,
  presetsLoading,
  onSelectPreset,
  onSavePreset,
  onDeletePreset,
}) => {
  const [editorOpen, setEditorOpen] = useState(false);
  const [editingId, setEditingId] = useState<string | null>(null);
  const [draft, setDraft] = useState<PresetDraft>(EMPTY_PRESET_DRAFT);

  const openNewEditor = () => {
    setEditingId(null);
    setDraft({
      ...EMPTY_PRESET_DRAFT,
      is_default: presets.length === 0,
    });
    setEditorOpen(true);
  };

  const openEditEditor = (preset: Record<string, unknown>) => {
    const id = typeof preset.id === "string" ? preset.id : null;
    setEditingId(id);
    setDraft({
      name: readPresetField(preset, ["name", "title"], "Пресет"),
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
      is_default: Boolean(preset.is_default),
    });
    setEditorOpen(true);
  };

  const handleSaveDraft = async () => {
    if (isLocked) return;
    await onSavePreset({
      id: editingId,
      name: draft.name.trim() || "Основной пресет",
      default_player_limit: Math.max(1, Number(draft.default_player_limit) || 18),
      default_entry_fee: Math.max(0, Number(draft.default_entry_fee) || 0),
      default_start_time: draft.default_start_time || "19:00",
      default_end_time: draft.default_end_time || "22:00",
      organizer_name: draft.organizer_name.trim(),
      payment_details: draft.payment_details.trim(),
      is_default: draft.is_default,
    });
    setEditorOpen(false);
    setEditingId(null);
  };

  const activePresetRecord =
    presetRaw ??
    presets.find((item) => String(item.id) === String(presetId)) ??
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
            className="btn btn-sm btn-outline-light"
            disabled={isLocked}
            onClick={openNewEditor}
          >
            + Новая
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
            const itemId =
              typeof item.id === "string" && item.id.trim()
                ? item.id
                : `preset-${idx}`;
            const isActive =
              presetId !== null && String(item.id) === String(presetId);
            const isDefault = Boolean(item.is_default);
            const title = readPresetField(item, ["name", "title"], "Пресет");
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
                  </div>
                  <div
                    className="small text-body-secondary"
                    style={{ fontVariantNumeric: "tabular-nums" }}
                  >
                    {start}–{end} · {limit} мест · {fee}
                  </div>
                </div>

                {isManager && (
                  <div className="d-flex gap-1 flex-shrink-0">
                    <button
                      type="button"
                      className="btn btn-sm btn-outline-light"
                      disabled={isLocked || isActive}
                      onClick={() => onSelectPreset(item)}
                    >
                      {isActive ? "Выбрана" : "Выбрать"}
                    </button>
                    <button
                      type="button"
                      className="btn btn-sm btn-outline-secondary text-light"
                      disabled={isLocked}
                      onClick={() => openEditEditor(item)}
                    >
                      Изм.
                    </button>
                    {!isDefault && (
                      <button
                        type="button"
                        className="btn btn-sm btn-outline-success"
                        disabled={isLocked}
                        onClick={() =>
                          void onSavePreset({
                            id: typeof item.id === "string" ? item.id : null,
                            name: title,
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
                            is_default: true,
                          })
                        }
                      >
                        По умолч.
                      </button>
                    )}
                    {typeof item.id === "string" && presets.length > 1 && (
                      <button
                        type="button"
                        className="btn btn-sm btn-outline-danger"
                        disabled={isLocked}
                        aria-label={`Удалить предустановку ${title}`}
                        onClick={() => void onDeletePreset(String(item.id))}
                      >
                        ×
                      </button>
                    )}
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
