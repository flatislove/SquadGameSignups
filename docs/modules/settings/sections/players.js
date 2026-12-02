import { escapeHtml } from "../../../shared/ui/layout.js";

export function renderPlayersSection(draft, state) {
  const d = draft.players;
  const players = Array.isArray(state.players) ? state.players : [];

  const listHtml = players.length
    ? players
        .map((p, idx) => {
          const title = p.name || p.first_name || `Участник #${idx + 1}`;
          const tgId = p.telegram_id ?? p.telegramId ?? p.id ?? "";
          const sub = [p.username ? `@${p.username}` : "", tgId ? `ID: ${tgId}` : ""]
            .filter(Boolean)
            .join(" · ");
          return `
            <div class="settings-list-item">
              <div class="settings-list-item__meta">
                <span class="settings-list-item__title">${escapeHtml(title)}</span>
                <span class="settings-list-item__sub">${escapeHtml(sub || "Без данных")}</span>
              </div>
              <button
                type="button"
                class="settings-btn"
                data-settings-action="edit-player"
                data-player-index="${idx}"
              >
                Изменить
              </button>
            </div>
          `;
        })
        .join("")
    : `<div class="settings-empty">Участники пока не добавлены</div>`;

  return `
    <section class="settings-card">
      <div class="settings-grid">
        <label class="settings-field">
          <span class="settings-field__label">Имя</span>
          <input
            type="text"
            class="settings-input"
            name="playerName"
            value="${escapeHtml(d.name)}"
            placeholder="Имя участника"
          />
        </label>

        <label class="settings-field">
          <span class="settings-field__label">Username</span>
          <input
            type="text"
            class="settings-input"
            name="playerUsername"
            value="${escapeHtml(d.username)}"
            placeholder="@username"
          />
        </label>

        <label class="settings-field">
          <span class="settings-field__label">Телеграм ID</span>
          <input
            type="text"
            inputmode="numeric"
            class="settings-input"
            name="playerTelegramId"
            value="${escapeHtml(d.telegramId)}"
            placeholder="123456789"
          />
        </label>
      </div>

      <div class="settings-actions">
        <button type="button" class="settings-btn" data-settings-action="reset-player">Очистить</button>
        <button type="button" class="settings-btn settings-btn--primary" data-settings-action="save-player">
          Сохранить
        </button>
      </div>
    </section>

    <section class="settings-card">
      <h3 class="settings-card__title">Участники</h3>
      <div class="settings-list">${listHtml}</div>
    </section>
  `;
}