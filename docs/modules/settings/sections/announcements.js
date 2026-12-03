import { escapeHtml } from "../../../shared/ui/layout.js";

export function renderAnnouncementsSection(draft, state) {
  const d = draft.announcements;
  const allVenues = Array.isArray(state.venues) ? state.venues : [];
  const selectedChatId = state.chatId !== undefined && state.chatId !== null ? String(state.chatId) : "";

  const groupVenues = selectedChatId
    ? allVenues.filter((v) => {
        const vChat = v.chat_id ?? v.chatId ?? v.group_id;
        return vChat === undefined || vChat === null || String(vChat) === selectedChatId;
      })
    : allVenues;

  const venueOptions = [
    `<option value="">Выберите площадку</option>`,
    ...groupVenues.map((v, idx) => {
      const vid = String(v.id ?? v.venue_id ?? idx);
      const vname = v.name || v.title || `Площадка #${idx + 1}`;
      return `<option value="${escapeHtml(vid)}" ${String(d.venueId) === vid ? "selected" : ""}>${escapeHtml(vname)}</option>`;
    }),
  ].join("");

  const remindersHtml = (d.reminders || [])
    .map(
      (rem, idx) => `
        <div class="settings-reminder-row" data-reminder-id="${escapeHtml(rem.id)}">
          <input
            type="date"
            class="settings-input"
            data-reminder-day="${escapeHtml(rem.id)}"
            value="${escapeHtml(rem.day || "")}"
            aria-label="День напоминания #${idx + 1}"
          />
          <input
            type="time"
            class="settings-input"
            data-reminder-time="${escapeHtml(rem.id)}"
            value="${escapeHtml(rem.time || "")}"
            aria-label="Время напоминания #${idx + 1}"
          />
          <button
            type="button"
            class="settings-btn settings-btn--danger"
            data-settings-action="remove-reminder"
            data-reminder-id="${escapeHtml(rem.id)}"
          >
            Удалить
          </button>
        </div>
      `
    )
    .join("");

  return `
    <section class="settings-card">
      <div class="settings-grid">
        <label class="settings-field">
          <span class="settings-field__label">Дата</span>
          <input type="date" class="settings-input" name="annDate" value="${escapeHtml(d.date)}" />
        </label>

        <label class="settings-field">
          <span class="settings-field__label">Время начала</span>
          <input type="time" class="settings-input" name="annStartTime" value="${escapeHtml(d.startTime)}" />
        </label>

        <label class="settings-field">
          <span class="settings-field__label">Время окончания</span>
          <input type="time" class="settings-input" name="annEndTime" value="${escapeHtml(d.endTime)}" />
        </label>

        <label class="settings-field">
          <span class="settings-field__label">Площадка группы</span>
          <select class="settings-select" name="annVenueId">
            ${venueOptions}
          </select>
        </label>

        <label class="settings-field">
          <span class="settings-field__label">Стоимость</span>
          <input type="number" min="0" step="any" class="settings-input" name="annPrice" value="${escapeHtml(d.price)}" placeholder="0" />
        </label>

        <label class="settings-field">
          <span class="settings-field__label">Лимит мест</span>
          <input type="number" min="1" max="200" class="settings-input" name="annSpotsLimit" value="${escapeHtml(d.spotsLimit)}" />
        </label>

        <label class="settings-field">
          <span class="settings-field__label">Имя организатора</span>
          <input
            type="text"
            class="settings-input"
            name="annOrganizerName"
            value="${escapeHtml(d.organizerName)}"
            placeholder="Имя или @username"
          />
        </label>

        <label class="settings-field">
          <span class="settings-field__label">Реквизиты организатора</span>
          <input
            type="text"
            class="settings-input"
            name="annOrganizerRequisites"
            value="${escapeHtml(d.organizerRequisites)}"
            placeholder="Карта, Kaspi, телефон или реквизиты"
          />
        </label>
      </div>

      <div class="settings-card">
        <div class="settings-card__header">
          <h3 class="settings-card__title">Напоминания</h3>
          <button type="button" class="settings-btn" data-settings-action="add-reminder">
            + Добавить
          </button>
        </div>
        <div class="settings-reminders">
          ${remindersHtml || `<div class="settings-empty">Напоминания не добавлены</div>`}
        </div>
      </div>

      <div class="settings-actions">
        <button type="button" class="settings-btn" data-settings-action="reset-announcement">Сбросить</button>
        <button type="button" class="settings-btn settings-btn--primary" data-settings-action="save-announcement">Сохранить анонс</button>
      </div>
    </section>
  `;
}