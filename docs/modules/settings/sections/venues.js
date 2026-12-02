import { escapeHtml } from "../../../shared/ui/layout.js";

export function renderVenuesSection(draft, state) {
  const d = draft.venues;
  const venues = Array.isArray(state.venues) ? state.venues : [];

  const listHtml = venues.length
    ? venues
        .map(
          (v, idx) => `
          <div class="settings-list-item">
            <div class="settings-list-item__meta">
              <span class="settings-list-item__title">${escapeHtml(v.name || `Площадка #${idx + 1}`)}</span>
              <span class="settings-list-item__sub">${escapeHtml(v.mapUrl || v.map_url || "")}</span>
            </div>
          </div>
        `
        )
        .join("")
    : `<div class="settings-empty">Площадки пока не добавлены</div>`;

  return `
    <section class="settings-card">
      <div class="settings-grid">
        <label class="settings-field">
          <span class="settings-field__label">Название</span>
          <input
            type="text"
            class="settings-input"
            name="venueName"
            value="${escapeHtml(d.name)}"
            placeholder="Название площадки"
          />
        </label>

        <label class="settings-field">
          <span class="settings-field__label">Ссылка на карте</span>
          <input
            type="url"
            class="settings-input"
            name="venueMapUrl"
            value="${escapeHtml(d.mapUrl)}"
            placeholder="https://..."
          />
        </label>
      </div>

      <div class="settings-actions">
        <button type="button" class="settings-btn" data-settings-action="reset-venue">Очистить</button>
        <button type="button" class="settings-btn settings-btn--primary" data-settings-action="save-venue">
          Сохранить
        </button>
      </div>
    </section>

    <section class="settings-card">
      <h3 class="settings-card__title">Список площадок</h3>
      <div class="settings-list">${listHtml}</div>
    </section>
  `;
}