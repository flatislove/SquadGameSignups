import {
  escapeHtml,
  formatGameMeta,
  formatGameOption,
  formatGameStatusLabel,
} from "./helpers.js";

function renderScoreStyles() {
  return `
    <style>
      @keyframes liveScoreDigitIn {
        0% {
          opacity: 0.2;
          transform: translateY(-7px) scale(0.92);
        }
        100% {
          opacity: 1;
          transform: translateY(0) scale(1);
        }
      }

      .live-score-box {
        min-height: clamp(5.25rem, 14vw, 6.75rem);
        display: flex;
        align-items: center;
        justify-content: center;
        touch-action: none;
        cursor: ew-resize;
      }

      .live-score-number {
        display: inline-block;
        font-size: clamp(3.25rem, 11vw, 5rem);
        font-weight: 800;
        line-height: 1;
        letter-spacing: -0.03em;
        font-variant-numeric: tabular-nums;
        transition: transform 180ms ease, opacity 180ms ease;
      }

      .live-score-number.is-score-changed {
        animation: liveScoreDigitIn 240ms cubic-bezier(0.22, 1, 0.36, 1);
      }
    </style>
  `;
}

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
      style="z-index: 1050; background: rgba(0, 0, 0, 0.65); backdrop-filter: blur(3px);"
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

function renderPlayerActionModal(state) {
  const modal = state.playerModal;
  if (!modal) return "";

  return `
    <div
      data-role="player-modal-backdrop"
      role="dialog"
      aria-modal="true"
      class="position-fixed top-0 start-0 w-100 h-100 d-flex align-items-center justify-content-center p-3"
      style="z-index: 1070; background: rgba(0, 0, 0, 0.72); backdrop-filter: blur(2px);"
    >
      <div
        class="card bg-body-tertiary border border-secondary-subtle rounded-4 shadow-lg w-100 p-3"
        style="max-width: 400px;"
      >
        <div class="text-center mb-3">
          <div class="h5 fw-bold text-primary mb-0">${escapeHtml(modal.playerName)}</div>
          <div class="small text-secondary">${modal.side === "left" ? "Левая команда" : "Правая команда"}</div>
        </div>

        <div class="d-flex flex-column gap-2">
          <button
            type="button"
            data-action="player-stat"
            data-stat="goal"
            class="btn btn-success py-2 fw-bold text-uppercase"
          >
            ГОЛ
          </button>
          <button
            type="button"
            data-action="player-stat"
            data-stat="assist"
            class="btn btn-success py-2 fw-bold text-uppercase"
          >
            ПАС
          </button>
          <button
            type="button"
            data-action="player-stat"
            data-stat="save"
            class="btn btn-success py-2 fw-bold text-uppercase"
          >
            ОТБОР
          </button>
          <button
            type="button"
            data-action="player-stat"
            data-stat="foul"
            class="btn btn-danger py-2 fw-bold text-uppercase"
          >
            ФОЛ
          </button>
          <button
            type="button"
            data-action="close-player-modal"
            class="btn btn-outline-secondary py-2 fw-semibold text-uppercase mt-1"
          >
            ЗАКРЫТЬ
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
          class="btn btn-outline-secondary btn-sm py-1 px-2"
        >
          ← Назад к игре
        </button>
        <h3 class="h6 fw-semibold mb-0">Составы</h3>
        <span class="small text-secondary">Записалось: ${state.signedUpPlayers.length}</span>
      </div>

      <div class="flex-grow-1 p-2 d-flex flex-column gap-3" style="overflow-y: auto;">
        <div class="border border-secondary-subtle rounded-3 p-2 bg-body-tertiary">
          <label class="form-label small fw-semibold text-secondary mb-1">Новая команда</label>
          <div class="input-group input-group-sm">
            <input
              type="text"
              data-field="newTeamName"
              value="${escapeHtml(state.newTeamName)}"
              placeholder="Например, К3 или Белые"
              class="form-control bg-body"
            />
            <button
              type="button"
              data-action="add-team"
              class="btn btn-primary fw-semibold"
            >
              + Добавить команду
            </button>
          </div>
        </div>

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
      const isSelected = selectedPlayerId === pid;
      const count = Number(p.actionsCount || 0);
      const btnClass = isSelected
        ? "btn btn-primary w-100 py-2 px-2 fw-semibold rounded-3 d-flex align-items-center justify-content-between gap-1"
        : "btn btn-outline-primary w-100 py-2 px-2 fw-semibold rounded-3 d-flex align-items-center justify-content-between gap-1 bg-primary bg-opacity-10 text-body border-primary border-opacity-25";

      return `
        <button
          type="button"
          data-action="player-click"
          data-side="${side}"
          data-player-id="${escapeHtml(pid)}"
          class="${btnClass}"
          style="min-height: 44px;"
        >
          <span class="text-truncate mx-auto">${escapeHtml(p.name)}</span>
          ${count > 0 ? `<span class="badge text-bg-dark flex-shrink-0">${count}</span>` : ""}
        </button>
      `;
    })
    .join("");

  const colBorder = isLeft ? "border-end border-secondary-subtle" : "";
  const scoreAccent = isLeft ? "text-primary" : "text-danger";
  const scoreBg = isLeft ? "bg-primary bg-opacity-10" : "bg-danger bg-opacity-10";
  const animSide = state.scoreAnimSide;
  const shouldAnimateScore = animSide === side || animSide === "both";
  const animClass = shouldAnimateScore ? "is-score-changed" : "";
  const animTick = Number(state.scoreAnimTick || 0);

  return `
    <div class="col-6 h-100 d-flex flex-column ${colBorder}" style="min-height: 0; overflow: hidden;">
      <div class="p-2 border-bottom border-secondary-subtle bg-body-tertiary d-flex flex-column gap-2 flex-shrink-0">
        <button
          type="button"
          data-action="substitute"
          data-side="${side}"
          ${!selectedPlayerId ? "disabled" : ""}
          class="btn btn-dark border border-secondary-subtle btn-sm py-2 fw-medium rounded-3"
        >
          ⇄ Замена
        </button>

        <select
          data-action="team-change"
          data-side="${side}"
          class="form-select form-select-sm bg-dark text-body border-secondary-subtle rounded-3 py-2"
        >
          ${teamOptions}
        </select>

        <div
          data-swipe-side="${side}"
          title="Свайп влево (-1) или вправо (+1) для изменения счёта"
          class="live-score-box rounded-3 border border-secondary-subtle ${scoreBg} px-2 text-center user-select-none"
        >
          <span
            key="${side}-${score}-${animTick}"
            class="live-score-number ${scoreAccent} ${animClass}"
          >${escapeHtml(score)}</span>
        </div>
      </div>

      <div class="flex-grow-1 p-2 d-flex flex-column gap-2" style="min-height: 0; overflow-y: auto;">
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
        class="btn btn-primary btn-sm py-1 px-2 fw-semibold"
      >
        Составы
      </button>
    `
    : "";

  const logsHtml =
    state.logs.length === 0
      ? `<div class="text-secondary small">Лог событий пуст</div>`
      : state.logs
          .map(
            (entry) => `
              <div class="d-flex align-items-center justify-content-between gap-2 small py-0">
                <span class="text-truncate">${escapeHtml(entry.text)}</span>
                <span class="text-secondary flex-shrink-0" style="font-size: 0.7rem;">${escapeHtml(entry.time)}</span>
              </div>
            `
          )
          .join("");

  return `
    <div data-bs-theme="dark" class="w-100">
      ${renderScoreStyles()}
      ${renderPickerModal(state)}

      <section
        class="position-fixed top-0 start-0 w-100 bg-dark text-light d-flex flex-column user-select-none"
        style="height: 100dvh; overflow: hidden; z-index: 1040;"
      >
        <header class="d-flex align-items-center justify-content-between gap-2 px-2 py-2 border-bottom border-secondary-subtle bg-body-tertiary flex-shrink-0">
          <div class="d-flex align-items-center gap-2 min-w-0">
            <button
              type="button"
              data-action="back-to-selector"
              class="btn btn-outline-secondary btn-sm py-1 px-2"
            >
              ← Игры
            </button>
            <span class="small fw-semibold text-truncate">${escapeHtml(state.currentGameTitle || "Игра")}</span>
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
            class="border border-secondary-subtle rounded-3 bg-dark px-2 py-1 small"
            style="height: 68px; overflow-y: auto;"
          >
            ${logsHtml}
          </div>

          <button
            type="button"
            data-action="undo"
            ${state.historyStack.length === 0 ? "disabled" : ""}
            class="btn btn-dark border border-secondary-subtle btn-sm w-100 py-2 fw-semibold text-uppercase"
          >
            ↺ ОТМЕНИТЬ ДЕЙСТВИЕ
          </button>

          <div class="row g-2">
            <div class="col-4">
              <button
                type="button"
                data-action="reset-score"
                class="btn btn-dark border border-secondary-subtle w-100 py-2 fw-bold text-uppercase"
              >
                СБРОС
              </button>
            </div>
            <div class="col-8">
              <button
                type="button"
                data-action="finish-game"
                ${state.gameFinished ? "disabled" : ""}
                class="btn btn-success w-100 py-2 fw-bold text-uppercase"
              >
                ${state.gameFinished ? "ЗАВЕРШЕНА" : "ЗАВЕРШИТЬ"}
              </button>
            </div>
          </div>
        </div>

        ${renderLineupsOverlay(state)}
        ${renderPlayerActionModal(state)}
      </section>
    </div>
  `;
}