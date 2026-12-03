export function registerGroupConfigAlpineData(draft, state = {}) {
  const alpine = window.Alpine;
  if (!alpine || typeof alpine.data !== "function") return;

  const initialDraft = draft?.groupConfig || {};
  const rawVenues = Array.isArray(state?.venues) ? state.venues : [];
  const normalizedVenues = rawVenues.map((v, idx) => ({
    id: String(v?.id ?? v?.venue_id ?? idx),
    name: v?.name || v?.title || `Площадка #${idx + 1}`,
  }));

  alpine.data("settingsGroupConfigSection", () => ({
    basePrice: initialDraft.basePrice ?? 0,
    spotsCount: initialDraft.spotsCount ?? 18,
    startTime: initialDraft.startTime ?? "",
    endTime: initialDraft.endTime ?? "",
    venueId:
      initialDraft.venueId !== undefined && initialDraft.venueId !== null
        ? String(initialDraft.venueId)
        : "",
    organizer: initialDraft.organizer ?? "",
    requisites: initialDraft.requisites ?? "",
    venues: normalizedVenues,

    saveGroupConfig() {
      const payload = {
        basePrice: Number(this.basePrice || 0),
        spotsCount: Number(this.spotsCount || 18),
        startTime: this.startTime,
        endTime: this.endTime,
        venueId: this.venueId || null,
        organizer: String(this.organizer || "").trim(),
        requisites: String(this.requisites || "").trim(),
      };

      window.dispatchEvent(
        new CustomEvent("settings:action", {
          detail: { action: "save-group-config", payload },
        })
      );
    },
  }));
}

export function renderGroupConfigSection(draft, state = {}) {
  registerGroupConfigAlpineData(draft, state);

  return `
    <form class="card bg-body-tertiary border rounded-4" x-data="settingsGroupConfigSection()" @submit.prevent="saveGroupConfig()">
      <div class="card-body d-flex flex-column gap-3">
        <div class="row g-2">
          <div class="col-12 col-sm-6">
            <label class="form-label small text-body-secondary mb-1">Базовая стоимость игры</label>
            <input
              type="number"
              min="0"
              step="any"
              class="form-control form-control-sm"
              name="cfgBasePrice"
              x-model.number="basePrice"
              placeholder="0"
            />
          </div>

          <div class="col-12 col-sm-6">
            <label class="form-label small text-body-secondary mb-1">Количество мест</label>
            <input
              type="number"
              min="1"
              max="200"
              class="form-control form-control-sm"
              name="cfgSpotsCount"
              x-model.number="spotsCount"
              placeholder="18"
            />
          </div>

          <div class="col-6 col-sm-6">
            <label class="form-label small text-body-secondary mb-1">Время начала</label>
            <input
              type="time"
              class="form-control form-control-sm"
              name="cfgStartTime"
              x-model="startTime"
            />
          </div>

          <div class="col-6 col-sm-6">
            <label class="form-label small text-body-secondary mb-1">Время окончания</label>
            <input
              type="time"
              class="form-control form-control-sm"
              name="cfgEndTime"
              x-model="endTime"
            />
          </div>

          <div class="col-12 col-sm-6">
            <label class="form-label small text-body-secondary mb-1">Площадка</label>
            <select class="form-select form-select-sm" name="cfgVenueId" x-model="venueId">
              <option value="">Выберите площадку</option>
              <template x-for="v in venues" :key="v.id">
                <option :value="v.id" x-text="v.name"></option>
              </template>
            </select>
          </div>

          <div class="col-12 col-sm-6">
            <label class="form-label small text-body-secondary mb-1">Организатор</label>
            <input
              type="text"
              class="form-control form-control-sm"
              name="cfgOrganizer"
              x-model="organizer"
              placeholder="Имя или @username организатора"
            />
          </div>

          <div class="col-12">
            <label class="form-label small text-body-secondary mb-1">Реквизиты</label>
            <input
              type="text"
              class="form-control form-control-sm"
              name="cfgRequisites"
              x-model="requisites"
              placeholder="Карта, Kaspi, телефон или реквизиты"
            />
          </div>
        </div>

        <div class="d-flex justify-content-end">
          <button
            type="submit"
            class="btn btn-primary btn-sm px-3"
            data-settings-action="save-group-config"
          >
            Сохранить
          </button>
        </div>
      </div>
    </form>
  `;
}