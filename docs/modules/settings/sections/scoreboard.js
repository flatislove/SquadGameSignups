export function renderScoreboardSection(draft) {
  const d = draft.scoreboard;
  return `
    <section class="settings-card">
      <label class="settings-toggle">
        <span class="settings-toggle__text">
          <span class="settings-toggle__title">Использовать табло</span>
        </span>
        <input
          type="checkbox"
          class="settings-toggle__checkbox"
          name="useScoreboard"
          ${d.useScoreboard ? "checked" : ""}
        />
      </label>
    </section>
  `;
}