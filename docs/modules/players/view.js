import { store } from "../../app/store.js";
import { playersApi } from "./api.js";
import { escapeHtml } from "../../shared/ui/layout.js";
import { emptyState } from "../../shared/ui/components.js";

export async function renderPlayersView(container) {
  const { chatId } = store.getState();
  const { players = [] } = await playersApi.listPlayers(chatId);
  const ratingsRes = chatId ? await playersApi.listRatings(chatId) : { ratings: [] };
  const ratingsMap = new Map((ratingsRes.ratings || []).map((r) => [String(r.player_id), r]));

  const rows = players
    .map((p) => {
      const r = ratingsMap.get(String(p.id));
      return `
        <tr>
          <td>${escapeHtml(p.name)}</td>
          <td class="muted">${escapeHtml(p.telegram_username ? `@${p.telegram_username}` : "—")}</td>
          <td>${r ? Number(r.mu).toFixed(2) : "25.00"}</td>
          <td>${r ? `${r.wins}W / ${r.losses}L` : "0W / 0L"}</td>
        </tr>`;
    })
    .join("");

  container.innerHTML = `
    <div class="card">
      <h3>Игроки и рейтинг</h3>
      ${rows ? `<table><thead><tr><th>Имя</th><th>Telegram</th><th>Mu</th><th>Победы/Поражения</th></tr></thead><tbody>${rows}</tbody></table>` : emptyState("Список игроков пуст")}
    </div>
  `;
}