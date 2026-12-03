function resolveInitialUseScoreboard(draft, state) {
  const draftVal = draft?.scoreboard?.useScoreboard;
  if (draftVal !== undefined && draftVal !== null) {
    return Boolean(draftVal);
  }
  const stateScoreboardVal = state?.scoreboard?.useScoreboard;
  if (stateScoreboardVal !== undefined && stateScoreboardVal !== null) {
    return Boolean(stateScoreboardVal);
  }
  if (state?.useScoreboard !== undefined && state?.useScoreboard !== null) {
    return Boolean(state.useScoreboard);
  }
  return false;
}

export function registerScoreboardAlpineData(draft, state = {}) {
  const alpine = window.Alpine;
  if (!alpine || typeof alpine.data !== "function") return;

  const initialUseScoreboard = resolveInitialUseScoreboard(draft, state);

  alpine.data("settingsScoreboardSection", () => ({
    useScoreboard: initialUseScoreboard,

    onToggle() {
      const enabled = Boolean(this.useScoreboard);
      this.useScoreboard = enabled;
      window.dispatchEvent(
        new CustomEvent("settings:action", {
          detail: {
            action: "toggle-scoreboard",
            useScoreboard: enabled,
          },
        })
      );
    },
  }));
}

export function renderScoreboardSection(draft, state = {}) {
  registerScoreboardAlpineData(draft, state);

  return `
    <section class="card bg-body-tertiary border rounded-4" x-data="settingsScoreboardSection()">
      <div class="card-body d-flex align-items-center justify-content-between gap-2 py-3">
        <label class="form-check-label fw-semibold mb-0" for="settingsUseScoreboard">
          Использовать табло
        </label>
        <div class="form-check form-switch mb-0">
          <input
            id="settingsUseScoreboard"
            type="checkbox"
            role="switch"
            class="form-check-input"
            name="useScoreboard"
            x-model="useScoreboard"
            @change="onToggle()"
          />
        </div>
      </div>
    </section>
  `;
}