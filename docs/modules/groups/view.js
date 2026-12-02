import { store } from "../../app/store.js";
import { groupsApi } from "./api.js";
import { escapeHtml } from "../../shared/ui/layout.js";
import { emptyState } from "../../shared/ui/components.js";

export async function renderGroupsView(container) {
  const { chatId } = store.getState();

  const [groupsRes, venuesRes] = await Promise.allSettled([
    groupsApi.listGroups(),
    groupsApi.listVenues(chatId),
  ]);

  const groups =
    groupsRes.status === "fulfilled" && Array.isArray(groupsRes.value?.groups)
      ? groupsRes.value.groups
      : [];
  const venues =
    venuesRes.status === "fulfilled" && Array.isArray(venuesRes.value?.venues)
      ? venuesRes.value.venues
      : [];

  const groupRows = groups
    .map(
      (g) => `
      <tr>
        <td>${escapeHtml(g.title)}</td>
        <td class="muted">${escapeHtml(g.chat_id)}</td>
        <td>${g.settings?.use_scoreboard ? "Да" : "Нет"}</td>
        <td><button type="button" data-select-chat="${escapeHtml(g.chat_id)}">Выбрать</button></td>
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

  const partialError = [
    groupsRes.status === "rejected" ? `Группы: ${groupsRes.reason?.message || "ошибка"}` : "",
    venuesRes.status === "rejected" ? `Площадки: ${venuesRes.reason?.message || "ошибка"}` : "",
  ]
    .filter(Boolean)
    .join(" · ");

  container.innerHTML = `
    ${partialError ? `<div class="card card--error">${escapeHtml(partialError)}</div>` : ""}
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
      if (!Number.isFinite(selected)) return;
      store.setState({ chatId: selected, gameId: null, matchId: null });
      store.setInfo(`Выбрана группа ${selected}`);
    });
  });
}