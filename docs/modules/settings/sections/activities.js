import { escapeHtml } from "../../../shared/ui/layout.js";

export function renderActivitiesSection(draft, state) {
  const d = draft.activities;
  const activities = Array.isArray(state.activities) ? state.activities : [];

  const listHtml = activities.length
    ? activities
        .map(
          (act, idx) => `
          <div class="settings-list-item">
            <div class="settings-list-item__meta">
              <span class="settings-list-item__title">${escapeHtml(act.name || act.title || `Активность #${idx + 1}`)}</span>
            </div>
            <span class="settings-badge">Вес: ${escapeHtml(act.weight ?? 1)}</span>
          </div>
        `
        )
        .join("")
    : `<div class="settings-empty">Активности пока не добавлены</div>`;

  return `
    <section class="settings-card">
      <div class="settings-grid">
        <label class="settings-field">
          <span class="settings-field__label">Название</span>
          <input
            type="text"
            class="settings-input"
            name="actName"
            value="${escapeHtml(d.name)}"
            placeholder="Название активности"
          />
        </label>

        <label class="settings-field">
          <span class="settings-field__label">Вес</span>
          <input
            type="number"
            step="any"
            class="settings-input"
            name="actWeight"
            value="${escapeHtml(d.weight)}"
            placeholder="1"
          />
        </label>
      </div>

      <div class="settings-actions">
        <button type="button" class="settings-btn" data-settings-action="reset-activity">Очистить</button>
        <button type="button" class="settings-btn settings-btn--primary" data-settings-action="save-activity">
          Сохранить
        </button>
      </div>
    </section>

    <section class="settings-card">
      <h3 class="settings-card__title">Список активностей</h3>
      <div class="settings-list">${listHtml}</div>
    </section>
  `;
}