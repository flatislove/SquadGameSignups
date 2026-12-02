import { store } from "../../app/store.js";
import { groupsApi } from "./api.js";
import { escapeHtml } from "../../shared/ui/layout.js";
import { emptyState } from "../../shared/ui/components.js";

export async function renderGroupsView(container) {
  const { chatId } = store.getState();
  const [{ groups = [] }, { venues = [] }] = await Promise.all([
    groupsApi.listGroups(),
    groupsApi.listVenues(chatId),
  ]);

  const groupRows = groups
    .map(
      (g) => `
      <tr>
        <td>${escapeHtml(g.title)}</td>
        <td class="muted">${g.chat_id}</td>
        <td>${g.settings?.use_scoreboard ? "Да" : "Нет"}</td>
        <td><button data-select-chat="${g.chat_id}">Выбрать</button></td>
      </tr>`
    )
    .join("");

  const venueRows = venues
    .map(
      (v) => `
      <tr>
        <td>${escapeHtml(v.name)}</td>
        <td class="muted">${escapeHtml(v.map_link || "—")}</td>
      </tr>`
    )
    .join("");

  container.innerHTML = `
    <div class="card">
      <h3>Группы</h3>
      ${groups.length ? `<table><thead><tr><th>Название</th><th>chat_id</th><th>Табло</th><th></th></tr></thead><tbody>${groupRows}</tbody></table>` : emptyState("Группы не найдены")}
    </div>
    <div class="card">
      <h3>Площадки</h3>
      ${venues.length ? `<table><thead><tr><th>Название</th><th>Ссылка</th></tr></thead><tbody>${venueRows}</tbody></table>` : emptyState("Площадки не найдены")}
    </div>
  `;

  container.querySelectorAll("button[data-select-chat]").forEach((btn) => {
    btn.addEventListener("click", () => {
      const selected = Number(btn.dataset.selectChat);
      store.setState({ chatId: selected, gameId: null, matchId: null });
      store.setInfo(`Выбрана группа ${selected}`);
    });
  });
}