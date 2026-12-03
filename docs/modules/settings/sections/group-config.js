import { escapeHtml } from "../../../shared/ui/layout.js";

export function renderGroupConfigSection(draft, state = {}) {
  const d = draft.groupConfig;
  const venues = Array.isArray(state.venues) ? state.venues : [];

  const venueOptions = [
    `<option value="">Выберите площадку</option>`,
    ...venues.map((v, idx) => {
      const vid = String(v.id ?? v.venue_id ?? idx);
      const vname = v.name || v.title || `Площадка #${idx + 1}`;
      return `<option value="${escapeHtml(vid)}" ${String(d.venueId) === vid ? "selected" : ""}>${escapeHtml(vname)}</option>`;
    }),
  ].join("");

  return `
    <section class="settings-card">
      <div class="settings-grid">
        <label class="settings-field">
          <span class="settings-field__label">Базовая стоимость игры</span>
          <input
            type="number"
            min="0"
            step="any"
            class="settings-input"
            name="cfgBasePrice"
            value="${escapeHtml(d.basePrice)}"
            placeholder="0"
          />
        </label>

        <label class="settings-field">
          <span class="settings-field__label">Количество мест</span>
          <input
            type="number"
            min="1"
            max="200"
            class="settings-input"
            name="cfgSpotsCount"
            value="${escapeHtml(d.spotsCount)}"
            placeholder="18"
          />
        </label>

        <label class="settings-field">
          <span class="settings-field__label">Время начала</span>
          <input
            type="time"
            class="settings-input"
            name="cfgStartTime"
            value="${escapeHtml(d.startTime)}"
          />
        </label>

        <label class="settings-field">
          <span class="settings-field__label">Время окончания</span>
          <input
            type="time"
            class="settings-input"
            name="cfgEndTime"
            value="${escapeHtml(d.endTime)}"
          />
        </label>

        <label class="settings-field">
          <span class="settings-field__label">Площадка</span>
          <select class="settings-select" name="cfgVenueId">
            ${venueOptions}
          </select>
        </label>

        <label class="settings-field">
          <span class="settings-field__label">Организатор</span>
          <input
            type="text"
            class="settings-input"
            name="cfgOrganizer"
            value="${escapeHtml(d.organizer)}"
            placeholder="Имя или @username организатора"
          />
        </label>
      </div>

      <label class="settings-field">
        <span class="settings-field__label">Реквизиты</span>
        <input
          type="text"
          class="settings-input"
          name="cfgRequisites"
          value="${escapeHtml(d.requisites)}"
          placeholder="Карта, Kaspi, телефон или реквизиты"
        />
      </label>

      <div class="settings-actions">
        <button type="button" class="settings-btn settings-btn--primary" data-settings-action="save-group-config">
          Сохранить
        </button>
      </div>
    </section>
  `;
}