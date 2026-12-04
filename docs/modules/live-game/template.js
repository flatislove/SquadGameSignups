import {
  escapeHtml,
  formatGameMeta,
  formatGameOption,
  formatGameStatusLabel,
} from "./helpers.js";

function renderPickerModal(state) {
  if (!state.pickerOpen) return "";

  let bodyHtml = "";
  if (state.errorMsg) {
    bodyHtml += `<div class="alert alert-danger py-2 px-3 small mb-0">${escapeHtml(state.errorMsg)}</div>`;
  }

  if (state.loading && state.activeGames.length === 0) {
    bodyHtml += `
      <div class="d-flex align-items-center gap-2 text-body-secondary small py-3">
        <span class="spinner-border spinner-border-sm" role="status" aria-hidden="true"></span>
        <span>Загрузка игр группы...</span>
      </div>
    `;
  } else if (!state.loading && state.activeGames.length === 0) {
    bodyHtml += `
      <div class="text-body-secondary small py-3">
        В выбранной группе сейчас нет актуальных игр.
      </div>
    `;
  } else {
    const itemsHtml = state.activeGames
      .map((g) => {
        const gid = String(g.id ?? g.game_id ?? "");
        const selected = String(state.selectedGameId) === gid;
        const btnClass = selected
          ? "w-100 text-start p-3 rounded-3 border border-primary bg-primary bg-opacity-10 d-flex align-items-center justify-content-between gap-2"
          : "w-100 text-start p-3 rounded-3 border border-secondary-subtle bg-body d-flex align-items-center justify-content-between gap-2";
        const badgeClass = selected ? "text-bg-primary" : "text-bg-secondary";
        const badgeText = selected ? "Выбрано" : formatGameStatusLabel(g.status);
        const meta = formatGameMeta(g);

        return `
          <button
            type="button"
            data-action="select-game"
            data-game-id="${escapeHtml(gid)}"
            class="${btnClass}"
          >
            <div class="min-w-0">
              <div class="fw-semibold text-truncate">${escapeHtml(formatGameOption(g))}</div>
              ${meta ? `<div class="small text-body-secondary">${escapeHtml(meta)}</div>` : ""}
            </div>
            <span class="badge flex-shrink-0 ${badgeClass}">${escapeHtml(badgeText)}</span>
          </button>
        `;
      })
      .join("");

    bodyHtml += `<div class="d-flex flex-column gap-2">${itemsHtml}</div>`;
  }

  const openDisabled = !state.selectedGameId || state.loading ? "disabled" : "";
  const spinnerHtml = state.loading
    ? `<span class="spinner-border spinner-border-sm me-1" role="status" aria-hidden="true"></span>`
    : "";

  return `
    <div
      data-role="picker-backdrop"
      role="dialog"
      aria-modal="true"
      aria-label="Выбор игры"
      class="position-fixed top-0 start-0 w-100 h-100 d-flex align-items-center justify-content-center p-3"
      style="z-index: 1050; background: rgba(0, 0, 0, 0.55); backdrop-filter: blur(2px);"
    >
      <div
        class="card bg-body-tertiary border border-secondary-subtle rounded-4 shadow-lg w-100"
        style="max-width: 540px; max-height: 85dvh; display: flex; flex-direction: column;"
      >
        <div class="card-header bg-transparent border-bottom border-secondary-subtle d-flex align-items-center justify-content-between gap-2 py-3 px-3">
          <div>
            <h3 class="h6 fw-bold mb-0">Выберите игру</h3>
            <div class="small text-body-secondary">Актуальные игры и анонсы группы</div>
          </div>
          <button
            type="button"
            data-action="cancel-picker"
            class="btn-close btn-close-white"
            aria-label="Закрыть"
          ></button>
        </div>

        <div class="card-body p-3 d-flex flex-column gap-2" style="overflow-y: auto;">
          ${bodyHtml}
        </div>

        <div class="card-footer bg-transparent border-top border-secondary-subtle d-flex align-items-center justify-content-end gap-2 py-2 px-3">
          <button
            type="button"
            data-action="cancel-picker"
            class="btn btn-outline-secondary btn-sm px-3"
          >
            Отмена
          </button>
          <button
            type="button"
            data-action="open-game"
            ${openDisabled}
            class="btn btn-primary btn-sm px-3 fw-semibold"
          >
            ${spinnerHtml}Открыть игру
          </button>
        </div>
      </div>
    </div>
  `;
}

function renderLineupsOverlay(state) {
  if (!state.lineupsOpen) return "";

  const signupsHtml =
    state.signedUpPlayers.length === 0
      ? `<div class="text-secondary small border border-secondary-subtle rounded-3 p-2">На эту игру пока никто не записался</div>`
      : state.signedUpPlayers
          .map((sp) => {
            const pid = String(sp.id);
            const currentTeam = state.teams.find((t) =>
              (t.players || []).some((p) => String(p.id) === pid)
            );
            const currentTeamId = currentTeam ? String(currentTeam.id) : "";

            const optionsHtml = [
              `<option value="" ${currentTeamId === "" ? "selected" : ""}>Без команды</option>`,
              ...state.teams.map((t) => {
                const tid = String(t.id);
                return `<option value="${escapeHtml(tid)}" ${currentTeamId === tid ? "selected" : ""}>${escapeHtml(t.name)}</option>`;
              }),
            ].join("");

            return `
              <div class="d-flex align-items-center justify-content-between gap-2 border border-secondary-subtle rounded-3 px-2 py-1 bg-body-tertiary">
                <span class="small fw-medium text-truncate">${escapeHtml(sp.name)}</span>
                <select
                  data-action="assign-player"
                  data-player-id="${escapeHtml(pid)}"
                  class="form-select form-select-sm"
                  style="max-width: 180px;"
                >
                  ${optionsHtml}
                </select>
              </div>
            `;
          })
          .join("");

  const teamsCardsHtml = state.teams
    .map((t) => {
      const tid = String(t.id);
      const playersList = (t.players || [])
        .map(
          (tp) => `
            <div class="d-flex align-items-center justify-content-between small px-2 py-1 rounded bg-body border border-secondary-subtle">
              <span class="text-truncate">${escapeHtml(tp.name)}</span>
              <button
                type="button"
                data-action="remove-player"
                data-team-id="${escapeHtml(tid)}"
                data-player-id="${escapeHtml(String(tp.id))}"
                class="btn btn-link btn-sm text-danger p-0 ms-2 text-decoration-none"
              >
                ×
              </button>
            </div>
          `
        )
        .join("");

      return `
        <div class="col-12 col-md-6">
          <div class="border border-secondary-subtle rounded-3 p-2 h-100 bg-body-tertiary">
            <div class="small fw-semibold mb-1">${escapeHtml(t.name)}</div>
            <div class="d-flex flex-column gap-1">${playersList}</div>
          </div>
        </div>
      `;
    })
    .join("");

  return `
    <div
      class="position-fixed top-0 start-0 w-100 h-100 bg-body d-flex flex-column"
      style="z-index: 1060;"
    >
      <div class="d-flex align-items-center justify-content-between gap-2 p-2 border-bottom border-secondary-subtle bg-body-tertiary flex-shrink-0">
        <button
          type="button"
          data-action="close-lineups"
          class="btn btn-outline-secondary btn-sm py-0 px-2"
        >
          ← Назад к игре
        </button>
        <h3 class="h6 fw-semibold mb-0">Составы</h3>
        <span class="small text-secondary">Записалось: ${state.signedUpPlayers.length}</span>
      </div>

      <div class="flex-grow-1 p-2 d-flex flex-column gap-3" style="overflow-y: auto;">
        <div>
          <div class="small fw-semibold text-secondary mb-1">
            Записались на игру (${state.signedUpPlayers.length})
          </div>
          <div class="d-flex flex-column gap-1">${signupsHtml}</div>
        </div>

        <div class="row g-2">${teamsCardsHtml}</div>
      </div>
    </div>
  `;
}

function renderTeamColumn(state, side) {
  const isLeft = side === "left";
  const selectedTeamId = isLeft ? state.leftTeamId : state.rightTeamId;
  const players = isLeft ? state.leftPlayers : state.rightPlayers;
  const selectedPlayerId = isLeft ? state.selectedLeftPlayerId : state.selectedRightPlayerId;
  const score = isLeft ? state.leftScore : state.rightScore;

  const placeholder = isLeft ? "Левая команда" : "Правая команда";
  const teamOptions = [
    `<option value="" ${selectedTeamId === "" ? "selected" : ""}>${placeholder}</option>`,
    ...state.teams.map((t) => {
      const tid = String(t.id);
      return `<option value="${escapeHtml(tid)}" ${selectedTeamId === tid ? "selected" : ""}>${escapeHtml(t.name)}</option>`;
    }),
  ].join("");

  const playersHtml = players
    .map((p) => {
      const pid = String(p.id);
      const active = selectedPlayerId === pid;
      const btnClass = active
        ? isLeft
          ? "btn btn-primary btn-sm w-100 d-flex align-items-center justify-content-between text-start py-1 px-2"
          : "btn btn-danger btn-sm w-100 d-flex align-items-center justify-content-between text-start py-1 px-2"
        : "btn btn-outline-secondary btn-sm w-100 d-flex align-items-center justify-content-between text-start py-1 px-2";
      const count = Number(p.actionsCount || 0);

      return `
        <button
          type="button"
          data-action="player-click"
          data-side="${side}"
          data-player-id="${escapeHtml(pid)}"
          class="${btnClass}"
        >
          <span class="text-truncate">${escapeHtml(p.name)}</span>
          ${count > 0 ? `<span class="badge text-bg-dark ms-1">${count}</span>` : ""}
        </button>
      `;
    })
    .join("");

  const colBorder = isLeft ? "border-end border-secondary-subtle" : "";
  const scoreBg = isLeft ? "bg-primary bg-opacity-10" : "bg-danger bg-opacity-10";
  const scoreColor = isLeft ? "text-primary" : "text-danger";

  return `
    <div class="col-6 h-100 d-flex flex-column ${colBorder}" style="min-height: 0; overflow: hidden;">
      <div class="p-2 border-bottom border-secondary-subtle bg-body-tertiary d-flex flex-column gap-1 flex-shrink-0">
        <select data-action="team-change" data-side="${side}" class="form-select form-select-sm">
          ${teamOptions}
        </select>

        <button
          type="button"
          data-action="substitute"
          data-side="${side}"
          ${!selectedPlayerId ? "disabled" : ""}
          class="btn btn-outline-warning btn-sm py-1"
        >
          Замена
        </button>
      </div>

      <div
        data-swipe-side="${side}"
        title="Свайп влево/вправо для изменения счёта"
        class="py-2 px-2 text-center border-bottom border-secondary-subtle ${scoreBg} flex-shrink-0"
        style="touch-action: none; cursor: ew-resize;"
      >
        <div class="text-secondary" style="font-size: 0.65rem; letter-spacing: 0.04em;">
          СЧЁТ ПАРТИИ (СВАЙП)
        </div>
        <div class="fs-2 fw-bold lh-1 ${scoreColor} mt-1">${score}</div>
      </div>

      <div class="flex-grow-1 p-1 d-flex flex-column gap-1" style="min-height: 0; overflow-y: auto;">
        ${playersHtml}
      </div>
    </div>
  `;
}

export function renderLiveGameTemplate(state) {
  const adminButtonsHtml = state.isAdminOrOwner
    ? `
      <button
        type="button"
        data-action="open-lineups"
        class="btn btn-primary btn-sm py-0 px-2"
      >
        Составы
      </button>
      <button
        type="button"
        data-action="finish-game"
        ${state.gameFinished ? "disabled" : ""}
        class="btn btn-outline-danger btn-sm py-0 px-2"
      >
        ${state.gameFinished ? "Завершена" : "Завершить игру"}
      </button>
    `
    : "";

  const logsHtml =
    state.logs.length === 0
      ? `<div class="text-secondary small">Лог пуст</div>`
      : state.logs
          .map(
            (entry) => `
              <div class="d-flex align-items-center justify-content-between gap-2 small">
                <span class="text-truncate">${escapeHtml(entry.text)}</span>
                <span class="text-secondary flex-shrink-0" style="font-size: 0.7rem;">${escapeHtml(entry.time)}</span>
              </div>
            `
          )
          .join("");

  return `
    <div class="w-100">
      ${renderPickerModal(state)}

      <section
        class="position-fixed top-0 start-0 w-100 bg-body text-body d-flex flex-column user-select-none"
        style="height: 100dvh; overflow: hidden; z-index: 1040;"
      >
        <header class="d-flex align-items-center justify-content-between gap-2 px-2 py-1 border-bottom border-secondary-subtle bg-body-tertiary flex-shrink-0">
          <div class="d-flex align-items-center gap-2 min-w-0">
            <button
              type="button"
              data-action="back-to-selector"
              class="btn btn-outline-secondary btn-sm py-0 px-2"
            >
              ← Игры
            </button>
            <span class="small fw-medium text-truncate">${escapeHtml(state.currentGameTitle || "Выберите игру")}</span>
          </div>

          <div class="d-flex align-items-center gap-1 flex-shrink-0">
            ${adminButtonsHtml}
          </div>
        </header>

        <div class="row g-0 flex-grow-1" style="min-height: 0; overflow: hidden;">
          ${renderTeamColumn(state, "left")}
          ${renderTeamColumn(state, "right")}
        </div>

        <div class="border-top border-secondary-subtle bg-body-tertiary p-2 d-flex flex-column gap-2 flex-shrink-0">
          <div
            class="border border-secondary-subtle rounded-3 bg-body px-2 py-1 small"
            style="height: 64px; overflow-y: auto;"
          >
            ${logsHtml}
          </div>

          <button
            type="button"
            data-action="undo"
            ${state.historyStack.length === 0 ? "disabled" : ""}
            class="btn btn-secondary btn-sm w-100 fw-semibold"
          >
            Отменить действие
          </button>

          <div class="d-flex align-items-center justify-content-between gap-2 border border-secondary-subtle rounded-3 bg-body px-2 py-1">
            <div class="d-flex align-items-center gap-1 min-w-0">
              <span class="small text-secondary text-nowrap">Старт партии:</span>
              <input
                type="number"
                min="0"
                max="99"
                data-field="presetLeftScore"
                value="${Number(state.presetLeftScore || 0)}"
                aria-label="Начальный счёт левой команды"
                class="form-control form-control-sm text-center fw-bold text-primary px-1"
                style="width: 48px;"
              />
              <span class="small text-secondary">:</span>
              <input
                type="number"
                min="0"
                max="99"
                data-field="presetRightScore"
                value="${Number(state.presetRightScore || 0)}"
                aria-label="Начальный счёт правой команды"
                class="form-control form-control-sm text-center fw-bold text-danger px-1"
                style="width: 48px;"
              />
            </div>

            <button
              type="button"
              data-action="start-subgame"
              class="btn btn-success btn-sm text-nowrap fw-semibold"
            >
              Завести игру
            </button>
          </div>
        </div>

        ${renderLineupsOverlay(state)}
      </section>
    </div>
  `;
}