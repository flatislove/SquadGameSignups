import { store } from "../../app/store.js";
import { groupsApi } from "./api.js";
import { canManageGroup } from "../../shared/lib/permissions.js";
import { escapeHtml } from "../../shared/ui/layout.js";
import { emptyState } from "../../shared/ui/components.js";

function renderMapLink(mapLink) {
  if (!mapLink) return "—";
  const raw = String(mapLink).trim();
  if (/^https?:\/\//i.test(raw)) {
    return `<a href="${escapeHtml(raw)}" target="_blank" rel="noopener noreferrer">Карта</a>`;
  }
  return escapeHtml(raw);
}

function renderAdminForms(user, activeChatId) {
  if (!canManageGroup(user)) return "";

  return `
    <div class="card">
      <h3>Добавить или обновить группу</h3>
      <form id="groupForm" class="row">
        <input type="number" name="chat_id" placeholder="chat_id" value="${escapeHtml(activeChatId ?? "")}" required />
        <input type="text" name="title" placeholder="Название группы" required />
        <label class="row muted">
          <input type="checkbox" name="use_scoreboard" />
          Табло
        </label>
        <button type="submit" class="primary">Сохранить группу</button>
      </form>
    </div>

    <div class="card">
      <h3>Добавить площадку</h3>
      <form id="venueForm" class="row">
        <input type="text" name="name" placeholder="Название зала" required />
        <input type="text" name="map_link" placeholder="Ссылка на 2ГИС / карты" />
        <button type="submit" class="primary">Добавить зал</button>
      </form>
    </div>
  `;
}

export async function renderGroupsView(container) {
  const state = store.getState();
  const { chatId, user } = state;

  container.innerHTML = `<div class="card muted">Загрузка групп и площадок...</div>`;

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
        <td class="muted">${renderMapLink(v.map_link)}</td>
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
    ${renderAdminForms(user, chatId)}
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

  const groupForm = container.querySelector("#groupForm");
  if (groupForm) {
    groupForm.addEventListener("submit", async (e) => {
      e.preventDefault();
      const fd = new FormData(groupForm);
      const submitBtn = groupForm.querySelector('button[type="submit"]');
      if (submitBtn) submitBtn.disabled = true;
      try {
        await groupsApi.upsertGroup({
          chat_id: Number(fd.get("chat_id")),
          title: String(fd.get("title") || "").trim(),
          settings: {
            use_scoreboard: fd.get("use_scoreboard") === "on",
          },
        });
        store.setInfo("Группа сохранена");
        await renderGroupsView(container);
      } catch (err) {
        if (submitBtn) submitBtn.disabled = false;
        store.setError(err?.message || "Не удалось сохранить группу");
      }
    });
  }

  const venueForm = container.querySelector("#venueForm");
  if (venueForm) {
    venueForm.addEventListener("submit", async (e) => {
      e.preventDefault();
      const fd = new FormData(venueForm);
      const submitBtn = venueForm.querySelector('button[type="submit"]');
      if (submitBtn) submitBtn.disabled = true;
      try {
        await groupsApi.createVenue({
          chat_id: store.getState().chatId,
          name: String(fd.get("name") || "").trim(),
          map_link: String(fd.get("map_link") || "").trim(),
        });
        store.setInfo("Площадка добавлена");
        await renderGroupsView(container);
      } catch (err) {
        if (submitBtn) submitBtn.disabled = false;
        store.setError(err?.message || "Не удалось добавить площадку");
      }
    });
  }
}