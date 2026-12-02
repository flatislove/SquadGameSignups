import { store } from "../../app/store.js";
import { scoreboardApi } from "./api.js";
import { formatScore } from "../../shared/lib/format.js";
import { badge, emptyState } from "../../shared/ui/components.js";
import { escapeHtml } from "../../shared/ui/layout.js";

export async function renderScoreboardView(container) {
  const { gameId, scoreboardId } = store.getState();
  const [devicesRes, liveState] = await Promise.all([
    scoreboardApi.listDevices(gameId),
    scoreboardApi.getState({ gameId, scoreboardId }),
  ]);

  const devices = devicesRes.scoreboards || [];
  const listHtml = devices
    .map(
      (d) => `
      <div class="row row--between row--padded">
        <div><strong>${escapeHtml(d.name)}</strong> ${badge(d.online ? "online" : "offline")}</div>
        <button data-sb-id="${d.id}">Выбрать табло</button>
      </div>`
    )
    .join("");

  container.innerHTML = `
    <div class="card">
      <div><strong>Live-состояние табло</strong> ${badge(liveState.active ? "active" : "idle")}</div>
      <div class="score">${formatScore(liveState.team_a_score, liveState.team_b_score)}</div>
      <div class="muted">Сет: ${liveState.set_number || 1} · Интервал опроса: ${liveState.poll_interval_seconds || 3}s</div>
    </div>
    <div class="card">
      <h3>Устройства</h3>
      ${listHtml || emptyState("Табло не зарегистрированы")}
    </div>
  `;

  container.querySelectorAll("button[data-sb-id]").forEach((btn) => {
    btn.addEventListener("click", () => {
      store.setState({ scoreboardId: btn.dataset.sbId });
      store.setInfo("Табло выбрано");
    });
  });
}