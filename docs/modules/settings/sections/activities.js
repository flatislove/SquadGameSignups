function normalizeWeight(value, fallback = 1) {
  if (value === "" || value === null || value === undefined) return fallback;
  const num = Number(value);
  return Number.isFinite(num) ? num : fallback;
}

export function registerActivitiesAlpineData(draft, state) {
  const alpine = window.Alpine;
  if (!alpine || typeof alpine.data !== "function") return;

  const initialDraft =
    draft?.activities && typeof draft.activities === "object" ? draft.activities : {};
  const initialList = Array.isArray(state?.activities) ? [...state.activities] : [];

  alpine.data("settingsActivitiesSection", () => ({
    name: initialDraft.name ?? "",
    weight: normalizeWeight(initialDraft.weight, 1),
    activities: initialList,

    activityTitle(act, idx) {
      return act?.name || act?.title || `Активность #${idx + 1}`;
    },

    activityWeight(act) {
      return normalizeWeight(act?.weight, 1);
    },

    resetActivity() {
      this.name = "";
      this.weight = 1;
      window.dispatchEvent(
        new CustomEvent("settings:action", {
          detail: { action: "reset-activity" },
        })
      );
    },

    saveActivity() {
      const cleanName = String(this.name || "").trim();
      if (!cleanName) return;

      const payload = {
        name: cleanName,
        weight: normalizeWeight(this.weight, 1),
      };

      this.activities = [...this.activities, payload];
      this.name = "";
      this.weight = 1;

      window.dispatchEvent(
        new CustomEvent("settings:action", {
          detail: { action: "save-activity", payload },
        })
      );
    },
  }));
}

export function renderActivitiesSection(draft, state) {
  registerActivitiesAlpineData(draft, state);

  return `
    <div class="d-flex flex-column gap-3" x-data="settingsActivitiesSection()">
      <form class="card bg-body-tertiary border rounded-4" @submit.prevent="saveActivity()">
        <div class="card-body d-flex flex-column gap-3">
          <div class="row g-2">
            <div class="col-12 col-sm-8">
              <label class="form-label small text-body-secondary mb-1" for="settingsActName">Название</label>
              <input
                id="settingsActName"
                type="text"
                class="form-control form-control-sm"
                name="actName"
                x-model="name"
                placeholder="Название активности"
              />
            </div>

            <div class="col-12 col-sm-4">
              <label class="form-label small text-body-secondary mb-1" for="settingsActWeight">Вес</label>
              <input
                id="settingsActWeight"
                type="number"
                step="any"
                class="form-control form-control-sm"
                name="actWeight"
                x-model.number="weight"
                placeholder="1"
              />
            </div>
          </div>

          <div class="d-flex flex-wrap justify-content-end gap-2">
            <button
              type="button"
              class="btn btn-outline-secondary btn-sm"
              data-settings-action="reset-activity"
              @click="resetActivity()"
            >
              Очистить
            </button>
            <button
              type="submit"
              class="btn btn-primary btn-sm"
              data-settings-action="save-activity"
            >
              Сохранить
            </button>
          </div>
        </div>
      </form>

      <div class="card bg-body-tertiary border rounded-4">
        <div class="card-header bg-transparent border-bottom pt-3 pb-2">
          <h3 class="h6 fw-bold mb-0">Список активностей</h3>
        </div>
        <div class="card-body">
          <template x-if="activities.length === 0">
            <div class="text-center text-body-secondary py-2 small">
              Активности пока не добавлены
            </div>
          </template>

          <div class="list-group list-group-flush" x-show="activities.length > 0">
            <template x-for="(act, idx) in activities" :key="String(act.id ?? idx)">
              <div class="list-group-item bg-transparent d-flex align-items-center justify-content-between gap-2 px-0">
                <span class="fw-semibold" x-text="activityTitle(act, idx)"></span>
                <span class="badge text-bg-secondary" x-text="'Вес: ' + activityWeight(act)"></span>
              </div>
            </template>
          </div>
        </div>
      </div>
    </div>
  `;
}