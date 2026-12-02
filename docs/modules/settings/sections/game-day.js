import { escapeHtml } from "../../../shared/ui/layout.js";

function isClosedGame(g) {
  const st = String(g?.status || g?.state || "").toLowerCase();
  return Boolean(
    g?.closed ||
      g?.is_closed ||
      st === "closed" ||
      st === "finished" ||
      st === "закрыта" ||
      st === "закрыт"
  );
}

export function renderGameDaySection(draft, state) {
  const d = draft.gameDay;
  const games = Array.isArray(state.games) ? state.games : [];

  if (d.selectedGameDayId !== null) {
    const selectedDay = games.find(
      (g, idx) => String(g.id ?? g.game_id ?? idx) === String(d.selectedGameDayId)
    );
    const dayTitle =
      selectedDay?.title ||
      selectedDay?.name ||
      selectedDay?.date ||
      `Игровой день #${d.selectedGameDayId}`;
    const dayGames = Array.isArray(selectedDay?.matches)
      ? selectedDay.matches
      : Array.isArray(selectedDay?.games)
        ? selectedDay.games
        : selectedDay
          ? [selectedDay]
          : [];

    const dayGamesCardsHtml = dayGames.length
      ? dayGames
          .map((item, idx) => {
            const title = item.title || item.name || `Игра #${idx + 1}`;
            const timeInfo = [item.start_time || item.time, item.end_time].filter(Boolean).join(" – ");
            const statusText =
              item.status || (item.is_closed || item.closed ? "Закрыта" : "Активна");
            return `
              <div class="settings-game-card">
                <div>
                  <div class="settings-game-card__title">${escapeHtml(title)}</div>
                  <div class="settings-game-card__meta">${escapeHtml(timeInfo || selectedDay?.date || "")}</div>
                </div>
                <span class="settings-badge">${escapeHtml(statusText)}</span>
              </div>
            `;
          })
          .join("")
      : `<div class="settings-empty">В этом игровом дне пока нет карточек игр</div>`;

    return `
      <section class="settings-card">
        <div class="settings-card__header">
          <div>
            <h3 class="settings-card__title">${escapeHtml(dayTitle)}</h3>
            <p class="settings-card__desc">Игры выбранного игрового дня</p>
          </div>
          <button type="button" class="settings-btn" data-settings-action="back-to-gamedays">
            ← К списку дней
          </button>
        </div>
        <div class="settings-cards-list">
          ${dayGamesCardsHtml}
        </div>
      </section>
    `;
  }

  const activeGames = games.filter((g) => !isClosedGame(g));
  const closedGames = games.filter((g) => isClosedGame(g));

  const activeCardsHtml = activeGames.length
    ? activeGames
        .map((g, idx) => {
          const gid = String(g.id ?? g.game_id ?? `active_${idx}`);
          const title = g.title || g.name || g.date || `Игра #${idx + 1}`;
          const meta = [g.date, g.time || g.start_time].filter(Boolean).join(" · ");
          const needsConfirm = String(d.confirmCloseId) === gid;

          return `
            <div class="settings-game-card" data-game-id="${escapeHtml(gid)}">
              <button
                type="button"
                class="settings-game-card__open"
                data-settings-action="open-gameday"
                data-game-id="${escapeHtml(gid)}"
              >
                <span class="settings-game-card__title">${escapeHtml(title)}</span>
                <span class="settings-game-card__meta">${escapeHtml(meta || "Открыть игры дня")}</span>
              </button>

              ${
                needsConfirm
                  ? `
                  <div class="settings-confirm-box">
                    <span>Закрыть игру «${escapeHtml(title)}»?</span>
                    <div class="settings-actions">
                      <button
                        type="button"
                        class="settings-btn"
                        data-settings-action="cancel-close-game"
                      >
                        Отмена
                      </button>
                      <button
                        type="button"
                        class="settings-btn settings-btn--danger"
                        data-settings-action="confirm-close-game"
                        data-game-id="${escapeHtml(gid)}"
                      >
                        Подтвердить
                      </button>
                    </div>
                  </div>
                `
                  : `
                  <div class="settings-actions">
                    <button
                      type="button"
                      class="settings-btn settings-btn--danger"
                      data-settings-action="ask-close-game"
                      data-game-id="${escapeHtml(gid)}"
                    >
                      Закрыть
                    </button>
                  </div>
                `
              }
            </div>
          `;
        })
        .join("")
    : `<div class="settings-empty">Активных игр у группы нет</div>`;

  const closedCardsHtml = closedGames.length
    ? closedGames
        .map((g, idx) => {
          const gid = String(g.id ?? g.game_id ?? `closed_${idx}`);
          const title = g.title || g.name || g.date || `Закрытая игра #${idx + 1}`;
          const meta = [g.date, g.time || g.start_time].filter(Boolean).join(" · ");
          return `
            <div class="settings-game-card" data-game-id="${escapeHtml(gid)}">
              <button
                type="button"
                class="settings-game-card__open"
                data-settings-action="open-gameday"
                data-game-id="${escapeHtml(gid)}"
              >
                <span class="settings-game-card__title">${escapeHtml(title)}</span>
                <span class="settings-game-card__meta">${escapeHtml(meta || "Открыть игры дня")}</span>
              </button>
              <span class="settings-badge">Закрыта</span>
            </div>
          `;
        })
        .join("")
    : `<div class="settings-empty">Закрытых игр пока нет</div>`;

  return `
    ${
      activeGames.length
        ? `
        <section class="settings-card">
          <h3 class="settings-card__title">Активные игры</h3>
          <div class="settings-cards-list">${activeCardsHtml}</div>
        </section>
      `
        : ""
    }

    <section class="settings-card">
      <h3 class="settings-card__title">Закрытые игры</h3>
      <div class="settings-cards-list">${closedCardsHtml}</div>
    </section>
  `;
}