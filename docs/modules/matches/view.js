import { store } from "../../app/store.js";
import { matchesApi } from "./api.js";
import { formatScore } from "../../shared/lib/format.js";
import { badge, emptyState } from "../../shared/ui/components.js";
import { escapeHtml } from "../../shared/ui/layout.js";

export async function renderMatchesView(container) {
  const { gameId, matchId } = store.getState();
  if (!gameId) {
    container.innerHTML = emptyState("Сначала выберите игру в разделе «Игры»");
    return;
  }

  const stateData = await matchesApi.getState(gameId);
  const teams = stateData.teams || [];
  const matches = stateData.matches || [];
  const teamNames = new Map(teams.map((t) => [String(t.id), t.name]));

  const current =
    matches.find((m) => String(m.id) === String(matchId)) ||
    matches.find((m) => m.match_status === "live") ||
    matches[0] ||
    null;

  if (!current) {
    container.innerHTML = emptyState("Матчи по этой игре ещё не созданы");
    return;
  }

  const nameA = teamNames.get(String(current.team_a_id)) || "Команда A";
  const nameB = teamNames.get(String(current.team_b_id)) || "Команда B";

  container.innerHTML = `
    <div class="card">
      <div class="row row--between">
        <div><strong>Сет ${current.set_number}</strong> ${badge(current.match_status)}</div>
        <button id="btn-undo">Отменить действие (Undo)</button>
      </div>
      <div class="score">${escapeHtml(nameA)} ${formatScore(current.team_a_score, current.team_b_score)} ${escapeHtml(nameB)}</div>
      <div class="row">
        <button class="primary" data-delta="a">+1 ${escapeHtml(nameA)}</button>
        <button data-delta="a-">-1 ${escapeHtml(nameA)}</button>
        <button class="primary" data-delta="b">+1 ${escapeHtml(nameB)}</button>
        <button data-delta="b-">-1 ${escapeHtml(nameB)}</button>
        <button class="danger" id="btn-finish">Завершить матч</button>
      </div>
    </div>
  `;

  const applyScore = async (nextA, nextB, nextStatus = current.match_status) => {
    await matchesApi.updateScore(current.id, {
      team_a_score: Math.max(0, nextA),
      team_b_score: Math.max(0, nextB),
      match_status: nextStatus,
    });
    store.setState({ matchId: current.id });
  };

  container.querySelector('[data-delta="a"]')?.addEventListener("click", () =>
    applyScore(current.team_a_score + 1, current.team_b_score, "live")
  );
  container.querySelector('[data-delta="a-"]')?.addEventListener("click", () =>
    applyScore(current.team_a_score - 1, current.team_b_score)
  );
  container.querySelector('[data-delta="b"]')?.addEventListener("click", () =>
    applyScore(current.team_a_score, current.team_b_score + 1, "live")
  );
  container.querySelector('[data-delta="b-"]')?.addEventListener("click", () =>
    applyScore(current.team_a_score, current.team_b_score - 1)
  );
  container.querySelector("#btn-finish")?.addEventListener("click", () =>
    applyScore(current.team_a_score, current.team_b_score, "finished")
  );
  container.querySelector("#btn-undo")?.addEventListener("click", async () => {
    await matchesApi.undoLastAction(gameId, current.id);
    store.setInfo("Последнее действие отменено");
    store.setState({ matchId: current.id });
  });
}