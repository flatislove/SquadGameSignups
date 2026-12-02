import { store } from "../../app/store.js";
import { matchesApi } from "./api.js";
import { formatMatchStatus, formatScore } from "../../shared/lib/format.js";
import { canManageMatches } from "../../shared/lib/permissions.js";
import { badge, emptyState } from "../../shared/ui/components.js";
import { escapeHtml } from "../../shared/ui/layout.js";

export async function renderMatchesView(container) {
  const targetContainer = container || document.getElementById("route-content");
  if (!targetContainer) return;

  const { gameId, matchId, user } = store.getState();
  if (!gameId) {
    targetContainer.innerHTML = emptyState("Сначала выберите игру в разделе «Игры»");
    return;
  }

  targetContainer.innerHTML = `<div class="card muted">Загрузка состояния матчей...</div>`;

  let stateData;
  try {
    stateData = await matchesApi.getState(gameId);
  } catch (err) {
    targetContainer.innerHTML = `
      <div class="card card--error">Не удалось загрузить матчи: ${escapeHtml(err?.message || "ошибка сети")}</div>
    `;
    return;
  }

  const teams = Array.isArray(stateData?.teams) ? stateData.teams : [];
  const matches = Array.isArray(stateData?.matches) ? stateData.matches : [];
  const teamNames = new Map(teams.map((t) => [String(t.id), t.name]));

  const current =
    matches.find((m) => String(m.id) === String(matchId)) ||
    matches.find((m) => m.match_status === "live") ||
    matches[0] ||
    null;

  if (!current) {
    targetContainer.innerHTML = emptyState("Матчи по этой игре ещё не созданы");
    return;
  }

  const canEdit = canManageMatches(user);
  const nameA = teamNames.get(String(current.team_a_id)) || "Команда A";
  const nameB = teamNames.get(String(current.team_b_id)) || "Команда B";
  const isFinished = current.match_status === "finished";

  const selectorHtml =
    matches.length > 1
      ? `
      <div class="card">
        <div class="row">
          <span class="muted">Матч / сет:</span>
          ${matches
            .map((m, idx) => {
              const a = teamNames.get(String(m.team_a_id)) || "A";
              const b = teamNames.get(String(m.team_b_id)) || "B";
              const activeCls = String(m.id) === String(current.id) ? "primary" : "";
              return `<button type="button" class="${activeCls}" data-select-match="${escapeHtml(m.id)}">#${idx + 1} · Сет ${escapeHtml(m.set_number)} (${escapeHtml(a)}–${escapeHtml(b)})</button>`;
            })
            .join("")}
        </div>
      </div>`
      : "";

  targetContainer.innerHTML = `
    ${selectorHtml}
    <div class="card">
      <div class="row row--between">
        <div>
          <strong>Сет ${escapeHtml(current.set_number)}</strong>
          ${badge(formatMatchStatus(current.match_status))}
        </div>
        <button type="button" id="btn-undo" ${!canEdit ? "disabled" : ""}>Отменить действие (Undo)</button>
      </div>
      <div class="score">${escapeHtml(nameA)} ${escapeHtml(formatScore(current.team_a_score, current.team_b_score))} ${escapeHtml(nameB)}</div>
      <div class="row">
        <button type="button" class="primary" data-delta="a" ${!canEdit || isFinished ? "disabled" : ""}>+1 ${escapeHtml(nameA)}</button>
        <button type="button" data-delta="a-" ${!canEdit || isFinished ? "disabled" : ""}>-1 ${escapeHtml(nameA)}</button>
        <button type="button" class="primary" data-delta="b" ${!canEdit || isFinished ? "disabled" : ""}>+1 ${escapeHtml(nameB)}</button>
        <button type="button" data-delta="b-" ${!canEdit || isFinished ? "disabled" : ""}>-1 ${escapeHtml(nameB)}</button>
        <button type="button" class="danger" id="btn-finish" ${!canEdit || isFinished ? "disabled" : ""}>Завершить матч</button>
      </div>
    </div>
  `;

  const actionButtons = Array.from(
    targetContainer.querySelectorAll("button[data-delta], #btn-finish, #btn-undo")
  );
  const setButtonsDisabled = (disabled) => {
    actionButtons.forEach((b) => {
      b.disabled = disabled;
    });
  };

  const applyScore = async (nextA, nextB, nextStatus = current.match_status) => {
    setButtonsDisabled(true);
    try {
      await matchesApi.updateScore(current.id, {
        team_a_score: Math.max(0, nextA),
        team_b_score: Math.max(0, nextB),
        match_status: nextStatus,
      });
      store.setState({ matchId: current.id });
      const freshContainer = document.getElementById("route-content") || targetContainer;
      await renderMatchesView(freshContainer);
    } catch (err) {
      setButtonsDisabled(false);
      store.setError(err?.message || "Не удалось обновить счёт");
    }
  };

  targetContainer.querySelectorAll("button[data-select-match]").forEach((btn) => {
    btn.addEventListener("click", async () => {
      store.setState({ matchId: btn.dataset.selectMatch });
      const freshContainer = document.getElementById("route-content") || targetContainer;
      await renderMatchesView(freshContainer);
    });
  });

  targetContainer.querySelector('[data-delta="a"]')?.addEventListener("click", () =>
    applyScore(Number(current.team_a_score || 0) + 1, Number(current.team_b_score || 0), "live")
  );
  targetContainer.querySelector('[data-delta="a-"]')?.addEventListener("click", () =>
    applyScore(Number(current.team_a_score || 0) - 1, Number(current.team_b_score || 0))
  );
  targetContainer.querySelector('[data-delta="b"]')?.addEventListener("click", () =>
    applyScore(Number(current.team_a_score || 0), Number(current.team_b_score || 0) + 1, "live")
  );
  targetContainer.querySelector('[data-delta="b-"]')?.addEventListener("click", () =>
    applyScore(Number(current.team_a_score || 0), Number(current.team_b_score || 0) - 1)
  );
  targetContainer.querySelector("#btn-finish")?.addEventListener("click", () =>
    applyScore(Number(current.team_a_score || 0), Number(current.team_b_score || 0), "finished")
  );
  targetContainer.querySelector("#btn-undo")?.addEventListener("click", async () => {
    setButtonsDisabled(true);
    try {
      await matchesApi.undoLastAction(gameId, current.id);
      store.setInfo("Последнее действие отменено");
      store.setState({ matchId: current.id });
      const freshContainer = document.getElementById("route-content") || targetContainer;
      await renderMatchesView(freshContainer);
    } catch (err) {
      setButtonsDisabled(false);
      store.setError(err?.message || "Не удалось отменить действие");
    }
  });
}