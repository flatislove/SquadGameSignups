function toNonNegativeNumber(value, fallback = 0) {
  if (value === "" || value === null || value === undefined) return fallback;
  const num = Number(value);
  return Number.isFinite(num) && num >= 0 ? num : fallback;
}

function toPositiveInt(value, fallback = 18) {
  if (value === "" || value === null || value === undefined) return fallback;
  const num = Number(value);
  return Number.isFinite(num) && num > 0 ? Math.trunc(num) : fallback;
}

function pickField(initialDraft, stateConfig, state, key, fallback = "") {
  if (initialDraft && initialDraft[key] !== undefined && initialDraft[key] !== null) {
    return initialDraft[key];
  }
  if (stateConfig && stateConfig[key] !== undefined && stateConfig[key] !== null) {
    return stateConfig[key];
  }
  if (state && state[key] !== undefined && state[key] !== null) {
    return state[key];
  }
  return fallback;
}

export function registerGroupConfigAlpineData(draft, state = {}) {
  const alpine = window.Alpine;
  if (!alpine || typeof alpine.data !== "function") return;

  const initialDraft =
    draft?.groupConfig && typeof draft.groupConfig === "object" ? draft.groupConfig : {};
  const stateConfig =
    state?.groupConfig && typeof state.groupConfig === "object" ? state.groupConfig : {};

  const allVenues = Array.isArray(state?.venues) ? state.venues : [];
  const selectedChatId =
    state?.chatId !== undefined && state?.chatId !== null && state?.chatId !== ""
      ? String(state.chatId)
      : "";

  const filteredVenues = selectedChatId
    ? allVenues.filter((v) => {
        const vChat = v?.chat_id ?? v?.chatId ?? v?.group_id;
        return vChat === undefined || vChat === null || String(vChat) === selectedChatId;
      })
    : allVenues;

  const normalizedVenues = filteredVenues.map((v, idx) => ({
    id: String(v?.id ?? v?.venue_id ?? idx),
    name: v?.name || v?.title || `Площадка #${idx + 1}`,
  }));

  const rawVenueId = pickField(initialDraft, stateConfig, state, "venueId", "");

  alpine.data("settingsGroupConfigSection", () => ({
    basePrice: toNonNegativeNumber(
      pickField(initialDraft, stateConfig, state, "basePrice", 0),
      0
    ),
    spotsCount: toPositiveInt(
      pickField(initialDraft, stateConfig, state, "spotsCount", 18),
      18
    ),
    startTime: pickField(initialDraft, stateConfig, state, "startTime", ""),
    endTime: pickField(initialDraft, stateConfig, state, "endTime", ""),
    venueId:
      rawVenueId !== undefined && rawVenueId !== null && rawVenueId !== ""
        ? String(rawVenueId)
        : "",
    organizer: pickField(initialDraft, stateConfig, state, "organizer", ""),
    requisites: pickField(initialDraft, stateConfig, state, "requisites", ""),
    venues: [...normalizedVenues],

    saveGroupConfig() {
      const payload = {
        basePrice: toNonNegativeNumber(this.basePrice, 0),
        spotsCount: toPositiveInt(this.spotsCount, 18),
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