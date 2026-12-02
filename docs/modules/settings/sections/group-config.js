import { escapeHtml } from "../../../shared/ui/layout.js";

export function renderGroupConfigSection(draft) {
  const d = draft.groupConfig;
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
          <span class="settings-field__label">Время окончания</span>
          <input
            type="time"
            class="settings-input"
            name="cfgEndTime"
            value="${escapeHtml(d.endTime)}"
          />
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