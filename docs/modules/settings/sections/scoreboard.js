export function registerScoreboardAlpineData(draft) {
  const alpine = window.Alpine;
  if (!alpine || typeof alpine.data !== "function") return;

  const initialDraft = draft?.scoreboard || {};

  alpine.data("settingsScoreboardSection", () => ({
    useScoreboard: Boolean(initialDraft.useScoreboard),

    onToggle() {
      window.dispatchEvent(
        new CustomEvent("settings:action", {
          detail: {
            action: "toggle-scoreboard",
            useScoreboard: Boolean(this.useScoreboard),
          },
        })
      );
    },
  }));
}

export function renderScoreboardSection(draft) {
  registerScoreboardAlpineData(draft);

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