export function renderScoreboardSection(draft) {
  const d = draft.scoreboard;
  return `
    <section class="settings-card">
      <label class="settings-switch-row">
        <span class="settings-switch-row__label">Использовать табло</span>
        <span class="settings-switch">
          <input
            type="checkbox"
            class="settings-switch__input"
            name="useScoreboard"
            ${d.useScoreboard ? "checked" : ""}
          />
          <span class="settings-switch__slider" aria-hidden="true"></span>
        </span>
      </label>
    </section>
  `;
}