function normalizeVenues(list) {
  if (!Array.isArray(list)) return [];
  return list.map((v, idx) => {
    const title = v?.name || v?.title || `Площадка #${idx + 1}`;
    const mapUrl = v?.mapUrl || v?.map_url || "";
    return {
      ...v,
      _title: title,
      _mapUrl: mapUrl,
    };
  });
}

export function registerVenuesAlpineData(draft, state) {
  const alpine = window.Alpine;
  if (!alpine || typeof alpine.data !== "function") return;

  const initialDraft = draft?.venues || {};
  const normalizedVenues = normalizeVenues(state?.venues);

  alpine.data("settingsVenuesSection", () => ({
    name: initialDraft.name ?? "",
    mapUrl: initialDraft.mapUrl ?? initialDraft.map_url ?? "",
    venues: normalizedVenues,

    resetVenue() {
      this.name = "";
      this.mapUrl = "";
      window.dispatchEvent(
        new CustomEvent("settings:action", {
          detail: { action: "reset-venue" },
        })
      );
    },

    saveVenue() {
      const cleanName = String(this.name || "").trim();
      if (!cleanName) return;
      const cleanMapUrl = String(this.mapUrl || "").trim();

      const payload = {
        name: cleanName,
        mapUrl: cleanMapUrl || null,
        map_url: cleanMapUrl || null,
      };

      this.venues = [
        ...this.venues,
        {
          ...payload,
          _title: cleanName,
          _mapUrl: cleanMapUrl,
        },
      ];

      this.name = "";
      this.mapUrl = "";

      window.dispatchEvent(
        new CustomEvent("settings:action", {
          detail: { action: "save-venue", payload },
        })
      );
    },
  }));
}

export function renderVenuesSection(draft, state) {
  registerVenuesAlpineData(draft, state);

  return `
    <div class="d-flex flex-column gap-3" x-data="settingsVenuesSection()">
      <form class="card bg-body-tertiary border rounded-4" @submit.prevent="saveVenue()">
        <div class="card-body d-flex flex-column gap-3">
          <div class="row g-2">
            <div class="col-12 col-sm-6">
              <label class="form-label small text-body-secondary mb-1" for="settingsVenueName">Название</label>
              <input
                id="settingsVenueName"
                type="text"
                class="form-control form-control-sm"
                name="venueName"
                x-model="name"
                placeholder="Название площадки"
              />
            </div>

            <div class="col-12 col-sm-6">
              <label class="form-label small text-body-secondary mb-1" for="settingsVenueMapUrl">Ссылка на карте</label>
              <input
                id="settingsVenueMapUrl"
                type="url"
                class="form-control form-control-sm"
                name="venueMapUrl"
                x-model="mapUrl"
                placeholder="https://..."
              />
            </div>
          </div>

          <div class="d-flex flex-wrap justify-content-end gap-2">
            <button
              type="button"
              class="btn btn-outline-secondary btn-sm"
              data-settings-action="reset-venue"
              @click="resetVenue()"
            >
              Очистить
            </button>
            <button
              type="submit"
              class="btn btn-primary btn-sm px-3"
              data-settings-action="save-venue"
            >
              Сохранить
            </button>
          </div>
        </div>
      </form>

      <section class="card bg-body-tertiary border rounded-4">
        <div class="card-header bg-transparent border-bottom pt-3 pb-2">
          <h3 class="h6 fw-bold mb-0">Список площадок</h3>
        </div>
        <div class="card-body">
          <template x-if="venues.length === 0">
            <div class="text-center text-body-secondary py-2 small">
              Площадки пока не добавлены
            </div>
          </template>

          <div class="list-group list-group-flush" x-show="venues.length > 0">
            <template x-for="(v, idx) in venues" :key="String(v.id ?? v.venue_id ?? idx)">
              <div class="list-group-item bg-transparent d-flex flex-column gap-1 px-0">
                <span class="fw-semibold" x-text="v._title"></span>
                <span
                  class="small text-body-secondary text-break"
                  x-show="v._mapUrl"
                  x-text="v._mapUrl"
                ></span>
              </div>
            </template>
          </div>
        </div>
      </section>
    </div>
  `;
}