import { store } from "../../app/store.js";
import { playersApi } from "./api.js";
import { formatPlayerName, formatRating } from "../../shared/lib/format.js";
import { canManageGroup } from "../../shared/lib/permissions.js";
import { escapeHtml } from "../../shared/ui/layout.js";
import { emptyState } from "../../shared/ui/components.js";

function renderCreatePlayerForm(canManage, chatId) {
  if (!canManage) return "";
  return `
    <div class="card">
      <h3>Добавить игрока</h3>
      <form id="createPlayerForm" class="row">
        <input type="text" name="name" placeholder="Имя" required />
        <input type="text" name="telegram_username" placeholder="username (без @)" />
        <input type="number" name="telegram_id" placeholder="Telegram ID" />
        <button type="submit" class="primary"${chatId ? "" : ""}>Добавить</button>
      </form>
    </div>
  `;
}

export async function renderPlayersView(container) {
  const { chatId, user } = store.getState();

  container.innerHTML = `<div class="card muted">Загрузка игроков и рейтинга...</div>`;

  const [playersRes, ratingsRes] = await Promise.allSettled([
    playersApi.listPlayers(chatId),
    chatId ? playersApi.listRatings(chatId) : Promise.resolve({ ratings: [] }),
  ]);

  if (playersRes.status === "rejected") {
    container.innerHTML = `
      <div class="card card--error">Не удалось загрузить игроков: ${escapeHtml(playersRes.reason?.message || "ошибка сети")}</div>
    `;
    return;
  }

  const players = Array.isArray(playersRes.value?.players) ? playersRes.value.players : [];
  const ratings =
    ratingsRes.status === "fulfilled" && Array.isArray(ratingsRes.value?.ratings)
      ? ratingsRes.value.ratings
      : [];
  const ratingsMap = new Map(ratings.map((r) => [String(r.player_id), r]));

  const canManage = canManageGroup(user);
  const ratingsWarning =
    ratingsRes.status === "rejected"
      ? `<div class="card card--error">Рейтинг не загружен: ${escapeHtml(ratingsRes.reason?.message || "ошибка")}</div>`
      : "";

  const rows = players
    .map((p) => {
      const r = ratingsMap.get(String(p.id));
      const cleanUsername = p.telegram_username ? String(p.telegram_username).replace(/^@/, "") : "";
      const muText = r ? formatRating(r.mu, 2) : "25.00";
      const wlText = r ? `${Number(r.wins || 0)}W / ${Number(r.losses || 0)}L` : "0W / 0L";

      return `
        <tr>
          <td>${escapeHtml(formatPlayerName(p))}</td>
          <td class="muted">${escapeHtml(cleanUsername ? `@${cleanUsername}` : "—")}</td>
          <td>${escapeHtml(muText)}</td>
          <td>${escapeHtml(wlText)}</td>
        </tr>`;
    })
    .join("");

  container.innerHTML = `
    ${ratingsWarning}
    ${renderCreatePlayerForm(canManage, chatId)}
    <div class="card">
      <h3>Игроки и рейтинг</h3>
      ${rows ? `<table><thead><tr><th>Имя</th><th>Telegram</th><th>Mu</th><th>Победы/Поражения</th></tr></thead><tbody>${rows}</tbody></table>` : emptyState("Список игроков пуст")}
    </div>
  `;

  const form = container.querySelector("#createPlayerForm");
  if (form) {
    form.addEventListener("submit", async (e) => {
      e.preventDefault();
      const fd = new FormData(form);
      const submitBtn = form.querySelector('button[type="submit"]');
      if (submitBtn) submitBtn.disabled = true;

      const username = String(fd.get("telegram_username") || "").trim().replace(/^@/, "");
      const tgIdRaw = String(fd.get("telegram_id") || "").trim();

      const payload = {
        name: String(fd.get("name") || "").trim(),
        telegram_username: username || null,
        telegram_id: tgIdRaw ? Number(tgIdRaw) : null,
      };
      if (chatId) {
        payload.chat_id = chatId;
      }

      try {
        await playersApi.createPlayer(payload);
        store.setInfo("Игрок добавлен");
        await renderPlayersView(container);
      } catch (err) {
        if (submitBtn) submitBtn.disabled = false;
        store.setError(err?.message || "Не удалось добавить игрока");
      }
    });
  }
}