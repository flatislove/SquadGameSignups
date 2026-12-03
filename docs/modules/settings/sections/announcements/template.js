export function renderAnnouncementsTemplate() {
  return `
    <form class="d-flex flex-column gap-3" x-data="settingsAnnouncementsSection()" @submit.prevent="saveAnnouncement()">
      <template x-if="error">
        <div class="alert alert-danger py-2 px-3 small mb-0" role="alert" x-text="error"></div>
      </template>

      <template x-if="statusMessage">
        <div class="alert alert-success py-2 px-3 small mb-0" role="status" x-text="statusMessage"></div>
      </template>

      <section class="card bg-body-tertiary border rounded-4">
        <div class="card-body">
          <div class="row g-2">
            <div class="col-12 col-sm-6 col-md-4">
              <label class="form-label small text-body-secondary mb-1">Дата</label>
              <input
                type="date"
                class="form-control form-control-sm"
                name="annDate"
                x-model="date"
                :disabled="submitting"
              />
            </div>

            <div class="col-6 col-sm-3 col-md-4">
              <label class="form-label small text-body-secondary mb-1">Время начала</label>
              <input
                type="time"
                class="form-control form-control-sm"
                name="annStartTime"
                x-model="startTime"
                :disabled="submitting"
              />
            </div>

            <div class="col-6 col-sm-3 col-md-4">
              <label class="form-label small text-body-secondary mb-1">Время окончания</label>
              <input
                type="time"
                class="form-control form-control-sm"
                name="annEndTime"
                x-model="endTime"
                :disabled="submitting"
              />
            </div>

            <div class="col-12 col-sm-6">
              <label class="form-label small text-body-secondary mb-1">Площадка группы</label>
              <select
                class="form-select form-select-sm"
                name="annVenueId"
                x-model="venueId"
                :disabled="submitting"
              >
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
                :disabled="submitting"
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
                :disabled="submitting"
              />
            </div>

            <div class="col-12 col-sm-6">
              <label class="form-label small text-body-secondary mb-1">Имя организатора</label>
              <input
                type="text"
                class="form-control form-control-sm"
                name="annOrganizerName"
                x-model="organizerName"
                :disabled="submitting"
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
                :disabled="submitting"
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
            :disabled="submitting"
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
                  :disabled="submitting"
                  :aria-label="'День напоминания #' + (idx + 1)"
                />
              </div>
              <div class="col-8 col-sm-5">
                <input
                  type="time"
                  class="form-control form-control-sm"
                  :data-reminder-time="rem.id"
                  x-model="rem.time"
                  :disabled="submitting"
                  :aria-label="'Время напоминания #' + (idx + 1)"
                />
              </div>
              <div class="col-4 col-sm-2 d-flex justify-content-end">
                <button
                  type="button"
                  class="btn btn-outline-danger btn-sm w-100"
                  data-settings-action="remove-reminder"
                  :data-reminder-id="rem.id"
                  :disabled="submitting"
                  @click="removeReminder(rem.id)"
                >
                  Удалить
                </button>
              </div>
            </div>
          </template>
        </div>
      </section>

      <section class="card bg-body-tertiary border rounded-4">
        <div class="card-header bg-transparent border-bottom pt-3 pb-2">
          <h3 class="h6 fw-bold mb-0">Публикация</h3>
        </div>
        <div class="card-body d-flex flex-column gap-3">
          <div class="d-flex flex-wrap gap-3">
            <div class="form-check">
              <input
                class="form-check-input"
                type="radio"
                name="annPublishMode"
                id="annPublishImmediate"
                value="immediate"
                x-model="publishMode"
                :disabled="submitting"
              />
              <label class="form-check-label small" for="annPublishImmediate">
                Опубликовать в группу сейчас
              </label>
            </div>

            <div class="form-check">
              <input
                class="form-check-input"
                type="radio"
                name="annPublishMode"
                id="annPublishScheduled"
                value="scheduled"
                x-model="publishMode"
                :disabled="submitting"
              />
              <label class="form-check-label small" for="annPublishScheduled">
                Запланировать публикацию
              </label>
            </div>
          </div>

          <template x-if="publishMode === 'scheduled'">
            <div class="row g-2">
              <div class="col-12 col-sm-6">
                <label class="form-label small text-body-secondary mb-1">День публикации</label>
                <input
                  type="date"
                  class="form-control form-control-sm"
                  name="annPublishDate"
                  x-model="publishDate"
                  :disabled="submitting"
                />
              </div>
              <div class="col-12 col-sm-6">
                <label class="form-label small text-body-secondary mb-1">Время публикации</label>
                <input
                  type="time"
                  class="form-control form-control-sm"
                  name="annPublishTime"
                  x-model="publishTime"
                  :disabled="submitting"
                />
              </div>
            </div>
          </template>

          <div class="d-flex flex-wrap justify-content-end gap-2">
            <button
              type="button"
              class="btn btn-success btn-sm px-3"
              data-settings-action="publish-announcement"
              :disabled="submitting"
              @click="publishNow()"
            >
              <span x-show="!submitting">Опубликовать сейчас</span>
              <span x-show="submitting">Сохранение...</span>
            </button>
          </div>
        </div>
      </section>

      <div class="d-flex flex-wrap justify-content-end gap-2">
        <button
          type="button"
          class="btn btn-outline-secondary btn-sm"
          data-settings-action="reset-announcement"
          :disabled="submitting"
          @click="resetAnnouncement()"
        >
          Сбросить
        </button>
        <button
          type="submit"
          class="btn btn-primary btn-sm px-3"
          data-settings-action="save-announcement"
          :disabled="submitting"
        >
          <span x-show="!submitting">Сохранить анонс</span>
          <span x-show="submitting">Сохранение...</span>
        </button>
      </div>
    </form>
  `;
}