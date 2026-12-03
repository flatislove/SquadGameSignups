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

function normalizeReminders(list) {
  if (!Array.isArray(list)) return [];
  return list.map((rem, idx) => ({
    id: rem?.id ?? `rem_${Date.now()}_${idx}`,
    day: rem?.day ?? "",
    time: rem?.time ?? "",
  }));
}

export function registerAnnouncementsAlpineData(draft, state) {
  const alpine = window.Alpine;
  if (!alpine || typeof alpine.data !== "function") return;

  const initialDraft =
    draft?.announcements && typeof draft.announcements === "object"
      ? draft.announcements
      : {};
  const fallbackVenueId =
    initialDraft.venueId !== undefined && initialDraft.venueId !== null && initialDraft.venueId !== ""
      ? String(initialDraft.venueId)
      : state?.announcements?.venueId !== undefined &&
          state?.announcements?.venueId !== null &&
          state?.announcements?.venueId !== ""
        ? String(state.announcements.venueId)
        : state?.venueId !== undefined && state?.venueId !== null && state?.venueId !== ""
          ? String(state.venueId)
          : "";

  const allVenues = Array.isArray(state?.venues) ? state.venues : [];
  const selectedChatId =
    state?.chatId !== undefined && state?.chatId !== null ? String(state.chatId) : "";

  const groupVenues = selectedChatId
    ? allVenues.filter((v) => {
        const vChat = v?.chat_id ?? v?.chatId ?? v?.group_id;
        return vChat === undefined || vChat === null || String(vChat) === selectedChatId;
      })
    : allVenues;

  const normalizedVenues = groupVenues.map((v, idx) => ({
    id: String(v?.id ?? v?.venue_id ?? idx),
    name: v?.name || v?.title || `Площадка #${idx + 1}`,
  }));

  const initialReminders = normalizeReminders(
    Array.isArray(initialDraft.reminders) ? initialDraft.reminders : state?.announcements?.reminders
  );

  alpine.data("settingsAnnouncementsSection", () => ({
    date: initialDraft.date ?? state?.announcements?.date ?? "",
    startTime: initialDraft.startTime ?? state?.announcements?.startTime ?? "",
    endTime: initialDraft.endTime ?? state?.announcements?.endTime ?? "",
    venueId: fallbackVenueId,
    price: toNonNegativeNumber(initialDraft.price ?? state?.announcements?.price, 0),
    spotsLimit: toPositiveInt(initialDraft.spotsLimit ?? state?.announcements?.spotsLimit, 18),
    organizerName: initialDraft.organizerName ?? state?.announcements?.organizerName ?? "",
    organizerRequisites:
      initialDraft.organizerRequisites ?? state?.announcements?.organizerRequisites ?? "",
    reminders: initialReminders,
    venues: [...normalizedVenues],

    addReminder() {
      const nextIndex = this.reminders.length + 1;
      this.reminders = [
        ...this.reminders,
        {
          id: `rem_${Date.now()}_${nextIndex}`,
          day: this.date || "",
          time: this.startTime || "",
        },
      ];
      window.dispatchEvent(
        new CustomEvent("settings:action", {
          detail: { action: "add-reminder", reminders: this.reminders },
        })
      );
    },

    removeReminder(reminderId) {
      this.reminders = this.reminders.filter((r) => String(r.id) !== String(reminderId));
      window.dispatchEvent(
        new CustomEvent("settings:action", {
          detail: { action: "remove-reminder", reminderId, reminders: this.reminders },
        })
      );
    },

    resetAnnouncement() {
      this.date = "";
      this.startTime = "";
      this.endTime = "";
      this.venueId = "";
      this.price = 0;
      this.spotsLimit = 18;
      this.organizerName = "";
      this.organizerRequisites = "";
      this.reminders = [];
      window.dispatchEvent(
        new CustomEvent("settings:action", {
          detail: { action: "reset-announcement" },
        })
      );
    },

    saveAnnouncement() {
      const payload = {
        date: this.date,
        startTime: this.startTime,
        endTime: this.endTime,
        venueId: this.venueId || null,
        price: toNonNegativeNumber(this.price, 0),
        spotsLimit: toPositiveInt(this.spotsLimit, 18),
        organizerName: String(this.organizerName || "").trim(),
        organizerRequisites: String(this.organizerRequisites || "").trim(),
        reminders: this.reminders.map((r) => ({
          id: r.id,
          day: r.day,
          time: r.time,
        })),
      };

      window.dispatchEvent(
        new CustomEvent("settings:action", {
          detail: { action: "save-announcement", payload },
        })
      );
    },
  }));
}

export function renderAnnouncementsSection(draft, state) {
  registerAnnouncementsAlpineData(draft, state);

  return `
    <form class="d-flex flex-column gap-3" x-data="settingsAnnouncementsSection()" @submit.prevent="saveAnnouncement()">
      <section class="card bg-body-tertiary border rounded-4">
        <div class="card-body">
          <div class="row g-2">
            <div class="col-12 col-sm-6 col-md-4">
              <label class="form-label small text-body-secondary mb-1">Дата</label>
              <input type="date" class="form-control form-control-sm" name="annDate" x-model="date" />
            </div>

            <div class="col-6 col-sm-3 col-md-4">
              <label class="form-label small text-body-secondary mb-1">Время начала</label>
              <input type="time" class="form-control form-control-sm" name="annStartTime" x-model="startTime" />
            </div>

            <div class="col-6 col-sm-3 col-md-4">
              <label class="form-label small text-body-secondary mb-1">Время окончания</label>
              <input type="time" class="form-control form-control-sm" name="annEndTime" x-model="endTime" />
            </div>

            <div class="col-12 col-sm-6">
              <label class="form-label small text-body-secondary mb-1">Площадка группы</label>
              <select class="form-select form-select-sm" name="annVenueId" x-model="venueId">
                <option value="">Выберите площадку</option>
                <template x-for="v in venues" :key="v.id">
                  <option :value="v.id" x-text="v.name"></option>
                </template>
              </select>
            </div>

            <div class="col-6 col-sm-3">
              <label class="form-label small text-body-secondary mb-1">Стоимость</label>
              <input
                type="number"
                min="0"
                step="any"
                class="form-control form-control-sm"
                name="annPrice"
                x-model.number="price"
                placeholder="0"
              />
            </div>

            <div class="col-6 col-sm-3">
              <label class="form-label small text-body-secondary mb-1">Лимит мест</label>
              <input
                type="number"
                min="1"
                max="200"
                class="form-control form-control-sm"
                name="annSpotsLimit"
                x-model.number="spotsLimit"
              />
            </div>

            <div class="col-12 col-sm-6">
              <label class="form-label small text-body-secondary mb-1">Имя организатора</label>
              <input
                type="text"
                class="form-control form-control-sm"
                name="annOrganizerName"
                x-model="organizerName"
                placeholder="Имя или @username"
              />
            </div>

            <div class="col-12 col-sm-6">
              <label class="form-label small text-body-secondary mb-1">Реквизиты организатора</label>
              <input
                type="text"
                class="form-control form-control-sm"
                name="annOrganizerRequisites"
                x-model="organizerRequisites"
                placeholder="Карта, Kaspi, телефон или реквизиты"
              />
            </div>
          </div>
        </div>
      </section>

      <section class="card bg-body-tertiary border rounded-4">
        <div class="card-header bg-transparent border-bottom d-flex align-items-center justify-content-between pt-3 pb-2">
          <h3 class="h6 fw-bold mb-0">Напоминания</h3>
          <button
            type="button"
            class="btn btn-outline-secondary btn-sm"
            data-settings-action="add-reminder"
            @click="addReminder()"
          >
            + Добавить
          </button>
        </div>
        <div class="card-body d-flex flex-column gap-2">
          <template x-if="reminders.length === 0">
            <div class="text-center text-body-secondary py-2 small">
              Напоминания не добавлены
            </div>
          </template>

          <template x-for="(rem, idx) in reminders" :key="String(rem.id)">
            <div class="row g-2 align-items-center" :data-reminder-id="rem.id">
              <div class="col-12 col-sm-5">
                <input
                  type="date"
                  class="form-control form-control-sm"
                  :data-reminder-day="rem.id"
                  x-model="rem.day"
                  :aria-label="'День напоминания #' + (idx + 1)"
                />
              </div>
              <div class="col-8 col-sm-5">
                <input
                  type="time"
                  class="form-control form-control-sm"
                  :data-reminder-time="rem.id"
                  x-model="rem.time"
                  :aria-label="'Время напоминания #' + (idx + 1)"
                />
              </div>
              <div class="col-4 col-sm-2 d-flex justify-content-end">
                <button
                  type="button"
                  class="btn btn-outline-danger btn-sm w-100"
                  data-settings-action="remove-reminder"
                  :data-reminder-id="rem.id"
                  @click="removeReminder(rem.id)"
                >
                  Удалить
                </button>
              </div>
            </div>
          </template>
        </div>
      </section>

      <div class="d-flex flex-wrap justify-content-end gap-2">
        <button
          type="button"
          class="btn btn-outline-secondary btn-sm"
          data-settings-action="reset-announcement"
          @click="resetAnnouncement()"
        >
          Сбросить
        </button>
        <button
          type="submit"
          class="btn btn-primary btn-sm px-3"
          data-settings-action="save-announcement"
        >
          Сохранить анонс
        </button>
      </div>
    </form>
  `;
}