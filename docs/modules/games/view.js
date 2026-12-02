import { store } from "../../app/store.js";
import { gamesApi } from "./api.js";
import { formatDate, formatMoney, formatTimeRange } from "../../shared/lib/format.js";
import { badge, emptyState } from "../../shared/ui/components.js";

export async function renderGamesView(container) {
  const { chatId } = store.getState();
  const { games = [] } = await gamesApi.listGames(chatId);

  const html = games.length
    ? games
        .map(
          (g) => `
          <div class="card">
            <div class="row row--between">
              <div>
                <strong>${formatDate(g.date)}</strong> · ${formatTimeRange(g.start_time, g.end_time)}
                ${badge(g.status)}
              </div>
              <div class="row">
                <span class="muted">${formatMoney(g.entry_fee)}</span>
                <button class="primary" data-open-match="${g.id}" data-chat="${g.chat_id}">К матчам</button>
              </div>
            </div>
          </div>`
        )
        .join("")
    : emptyState("Игры не найдены");

  container.innerHTML = `<h3>Игровые дни</h3>${html}`;

  container.querySelectorAll("button[data-open-match]").forEach((btn) => {
    btn.addEventListener("click", () => {
      store.setState({
        gameId: btn.dataset.openMatch,
        chatId: Number(btn.dataset.chat) || store.getState().chatId,
        route: "matches",
      });
    });
  });
}