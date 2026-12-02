import { store } from "../../app/store.js";
import { scoreboardApi } from "./api.js";
import { formatScore } from "../../shared/lib/format.js";
import { canManageMatches } from "../../shared/lib/permissions.js";
import { badge, emptyState } from "../../shared/ui/components.js";
import { escapeHtml } from "../../shared/ui/layout.js";

export async function renderScoreboardView(container) {
  const { gameId, scoreboardId, user } = store.getState();

  container.innerHTML = `<div class="card muted">Загрузка состояния табло...</div>`;

  const [devicesRes, stateRes] = await Promise.allSettled([
    scoreboardApi.listDevices(gameId),
    scoreboardApi.getState({ gameId, scoreboardId }),
  ]);

  if (devicesRes.status === "rejected" && stateRes.status === "rejected") {
    const errMsg = devicesRes.reason?.message || stateRes.reason?.message || "ошибка сети";
    container.innerHTML = `
      <div class="card card--error">Не удалось загрузить данные табло: ${escapeHtml(errMsg)}</div>
    `;
    return;
  }

  const devices =
    devicesRes.status === "fulfilled" && Array.isArray(devicesRes.value?.scoreboards)
      ? devicesRes.value.scoreboards
      : [];
  const liveState = stateRes.status === "fulfilled" && stateRes.value ? stateRes.value : {};

  const canBind = canManageMatches(user) && Boolean(gameId);

  const listHtml = devices
    .map((d) => {
      const isSelected = String(d.id) === String(scoreboardId);
      const statusBadge = badge(
        d.online ? "online" : "offline",
        d.online ? "ok" : "danger"
      );
      const selectBtn = `<button type="button" class="${isSelected ? "primary" : ""}" data-sb-id="${escapeHtml(d.id)}">${isSelected ? "Выбрано" : "Выбрать табло"}</button>`;
      const bindBtn = canBind
        ? `<button type="button" data-bind-sb="${escapeHtml(d.id)}">Привязать игру</button>`
        : "";

      return `
        <div class="row row--between row--padded">
          <div>
            <strong>${escapeHtml(d.name)}</strong>
            ${statusBadge}
            ${d.active_game_id ? `<span class="muted">· Игра #${escapeHtml(d.active_game_id)}</span>` : ""}
          </div>
          <div class="row">
            ${selectBtn}
            ${bindBtn}
          </div>
        </div>`;
    })
    .join("");

  const partialError = [
    devicesRes.status === "rejected" ? `Устройства: ${devicesRes.reason?.message || "ошибка"}` : "",
    stateRes.status === "rejected" ? `Состояние: ${stateRes.reason?.message || "ошибка"}` : "",
  ]
    .filter(Boolean)
    .join(" · ");

  container.innerHTML = `
    ${partialError ? `<div class="card card--error">${escapeHtml(partialError)}</div>` : ""}
    <div class="card">
      <div>
        <strong>Live-состояние табло</strong>
        ${badge(liveState.active ? "active" : "idle", liveState.active ? "ok" : "")}
      </div>
      <div class="score">${escapeHtml(formatScore(liveState.team_a_score, liveState.team_b_score))}</div>
      <div class="muted">Сет: ${escapeHtml(liveState.set_number || 1)} · Интервал опроса: ${escapeHtml(liveState.poll_interval_seconds || 3)}s</div>
    </div>
    <div class="card">
      <h3>Устройства</h3>
      ${listHtml || emptyState("Табло не зарегистрированы")}
    </div>
  `;

  container.querySelectorAll("button[data-sb-id]").forEach((btn) => {
    btn.addEventListener("click", async () => {
      store.setState({ scoreboardId: btn.dataset.sbId });
      store.setInfo("Табло выбрано");
      await renderScoreboardView(container);
    });
  });

  container.querySelectorAll("button[data-bind-sb]").forEach((btn) => {
    btn.addEventListener("click", async () => {
      const sbId = btn.dataset.bindSb;
      btn.disabled = true;
      try {
        await scoreboardApi.bindGame(sbId, gameId);
        store.setState({ scoreboardId: sbId });
        store.setInfo(`Игра #${gameId} привязана к табло`);
        await renderScoreboardView(container);
      } catch (err) {
        btn.disabled = false;
        store.setError(err?.message || "Не удалось привязать игру к табло");
      }
    });
  });
}