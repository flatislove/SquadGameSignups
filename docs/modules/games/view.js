import { store } from "../../app/store.js";
import { gamesApi } from "./api.js";
import { formatDate, formatMoney, formatTimeRange } from "../../shared/lib/format.js";
import { canEditGame, canManageGroup, isAuthenticated } from "../../shared/lib/permissions.js";
import { badge, emptyState } from "../../shared/ui/components.js";
import { escapeHtml } from "../../shared/ui/layout.js";

function renderCreateGameForm(chatId) {
  if (!chatId) return "";
  return `
    <form id="createGameForm" class="card">
      <div class="card__header"><h3 class="card__title">Новый игровой день</h3></div>
      <div class="row">
        <input type="date" name="date" required />
        <input type="time" name="start_time" value="19:00" required />
        <input type="time" name="end_time" value="22:00" required />
        <input type="number" name="entry_fee" min="0" step="100" value="0" placeholder="Взнос" />
        <input type="number" name="player_limit" min="1" max="60" value="18" placeholder="Лимит" />
        <button type="submit" class="primary">Создать</button>
      </div>
    </form>
  `;
}

export async function renderGamesView(container) {
  const targetContainer = container || document.getElementById("route-content");
  if (!targetContainer) return;

  const state = store.getState();
  const { chatId, user } = state;

  targetContainer.innerHTML = `<h3>Игровые дни</h3><div class="card muted">Загрузка...</div>`;

  let games = [];
  try {
    const data = await gamesApi.listGames(chatId);
    games = Array.isArray(data?.games) ? data.games : [];
  } catch (err) {
    targetContainer.innerHTML = `
      <h3>Игровые дни</h3>
      <div class="card card--error">Не удалось загрузить игры: ${escapeHtml(err?.message || "ошибка сети")}</div>
    `;
    return;
  }

  const createFormHtml = canManageGroup(user) ? renderCreateGameForm(chatId) : "";

  const listHtml = games.length
    ? games
        .map((g) => {
          const canSignup = isAuthenticated(user) && g.status !== "cancelled";
          const signupBtn = canSignup
            ? `<button type="button" data-signup-game="${escapeHtml(g.id)}">Записаться</button>`
            : "";
          const editBadge = canEditGame(user, g) ? badge("Редактор", "ok") : "";

          return `
            <div class="card">
              <div class="row row--between">
                <div>
                  <strong>${escapeHtml(formatDate(g.date))}</strong> · ${escapeHtml(formatTimeRange(g.start_time, g.end_time))}
                  ${badge(g.status)}
                  ${editBadge}
                  <div class="muted" data-signups-for="${escapeHtml(g.id)}">Лимит игроков: ${escapeHtml(g.player_limit ?? "-")}</div>
                </div>
                <div class="row">
                  <span class="muted">${escapeHtml(formatMoney(g.entry_fee))}</span>
                  ${signupBtn}
                  <button type="button" class="primary" data-open-match="${escapeHtml(g.id)}" data-chat="${escapeHtml(g.chat_id)}">К матчам</button>
                </div>
              </div>
            </div>`;
        })
        .join("")
    : emptyState("Игры не найдены");

  targetContainer.innerHTML = `<h3>Игровые дни</h3>${createFormHtml}${listHtml}`;

  targetContainer.querySelectorAll("button[data-open-match]").forEach((btn) => {
    btn.addEventListener("click", () => {
      store.setState({
        gameId: btn.dataset.openMatch,
        chatId: Number(btn.dataset.chat) || store.getState().chatId,
        route: "matches",
      });
    });
  });

  targetContainer.querySelectorAll("button[data-signup-game]").forEach((btn) => {
    btn.addEventListener("click", async () => {
      const gameId = btn.dataset.signupGame;
      const currentUser = store.getState().user;
      if (!gameId) return;

      btn.disabled = true;
      try {
        await gamesApi.upsertSignup({
          game_id: gameId,
          telegram_id: currentUser?.id,
          status: "going",
        });
        const signupsRes = await gamesApi.listSignups(gameId).catch(() => null);
        const count = Array.isArray(signupsRes?.signups) ? signupsRes.signups.length : null;
        const safeId = typeof CSS !== "undefined" && CSS.escape ? CSS.escape(gameId) : gameId;
        const infoEl = targetContainer.querySelector(`[data-signups-for="${safeId}"]`);
        if (infoEl && count !== null) {
          infoEl.textContent = `Записано игроков: ${count}`;
        }
        btn.textContent = "Записан";
      } catch (err) {
        btn.disabled = false;
        store.setError(err?.message || "Не удалось записаться на игру");
      }
    });
  });

  const createForm = targetContainer.querySelector("#createGameForm");
  if (createForm) {
    createForm.addEventListener("submit", async (e) => {
      e.preventDefault();
      const fd = new FormData(createForm);
      const submitBtn = createForm.querySelector('button[type="submit"]');
      if (submitBtn) submitBtn.disabled = true;
      try {
        await gamesApi.createGame({
          chat_id: chatId,
          date: String(fd.get("date") || ""),
          start_time: String(fd.get("start_time") || "19:00"),
          end_time: String(fd.get("end_time") || "22:00"),
          entry_fee: Number(fd.get("entry_fee") || 0),
          player_limit: Number(fd.get("player_limit") || 18),
        });
        store.setInfo("Игровой день создан");
        const freshContainer = document.getElementById("route-content") || targetContainer;
        await renderGamesView(freshContainer);
      } catch (err) {
        if (submitBtn) submitBtn.disabled = false;
        store.setError(err?.message || "Не удалось создать игру");
      }
    });
  }
}