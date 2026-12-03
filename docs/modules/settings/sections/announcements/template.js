export function renderAnnouncementsTemplate() {
  return `
    <div
      class="d-flex flex-column gap-3"
      x-data="settingsAnnouncementsSection()"
      @shell:step-back.window="handleStepBack($event)"
      @keydown.escape.window="if (modalOpen && !submitting) closeModal()"
    >
      <template x-if="error && !modalOpen">
        <div class="alert alert-danger py-2 px-3 small mb-0" role="alert" x-text="error"></div>
      </template>

      <template x-if="statusMessage && !modalOpen">
        <div class="alert alert-success py-2 px-3 small mb-0" role="status" x-text="statusMessage"></div>
      </template>

      <!-- Блок 1: только кнопка создания анонса -->
      <section class="card bg-body-tertiary border rounded-4">
        <div class="card-body d-flex align-items-center justify-content-between gap-2">
          <button
            type="button"
            class="btn btn-primary btn-sm px-3"
            data-settings-action="open-create-announcement"
            :disabled="submitting"
            @click="openCreateModal()"
          >
            Создать анонс
          </button>
        </div>
      </section>

      <!-- Блок 2: существующие анонсы с фильтром по статусу и редактированием -->
      <section class="card bg-body-tertiary border rounded-4">
        <div class="card-header bg-transparent border-bottom d-flex flex-wrap align-items-center justify-content-between gap-2 pt-3 pb-2">
          <h3 class="h6 fw-bold mb-0">Существующие анонсы</h3>
          <div class="d-flex align-items-center gap-2">
            <label class="form-label small text-body-secondary mb-0" for="annStatusFilter">
              Статус
            </label>
            <select
              id="annStatusFilter"
              class="form-select form-select-sm w-auto"
              x-model="statusFilter"
            >
              <option value="all">Все</option>
              <option value="published">Опубликованные</option>
              <option value="scheduled">Запланированные</option>
              <option value="draft">Черновики</option>
              <option value="closed">Закрытые</option>
            </select>
          </div>
        </div>

        <div class="card-body d-flex flex-column gap-2">
          <template x-if="filteredAnnouncements.length === 0">
            <div class="text-center text-body-secondary py-3 small">
              Анонсы не найдены
            </div>
          </template>

          <template x-for="ann in filteredAnnouncements" :key="String(ann.id)">
            <div class="border rounded-3 p-3 bg-body d-flex flex-wrap align-items-center justify-content-between gap-2">
              <div class="d-flex flex-column gap-1">
                <div class="d-flex align-items-center gap-2 flex-wrap">
                  <span class="fw-semibold small" x-text="ann.title"></span>
                  <span class="badge text-bg-secondary" x-text="ann.statusLabel"></span>
                </div>
                <div class="small text-body-secondary" x-text="ann.metaText"></div>
              </div>

              <button
                type="button"
                class="btn btn-outline-secondary btn-sm"
                data-settings-action="edit-announcement"
                :data-announcement-id="ann.id"
                :disabled="submitting"
                @click="openEditModal(ann)"
              >
                Редактировать
              </button>
            </div>
          </template>
        </div>
      </section>

      <!-- Попап создания / редактирования анонса -->
      <template x-if="modalOpen">
        <div
          role="dialog"
          aria-modal="true"
          class="position-fixed top-0 start-0 w-100 h-100 d-flex align-items-center justify-content-center p-3"
          style="background: rgba(0, 0, 0, 0.55); z-index: 1055;"
          @click.self="closeModal()"
        >
          <div class="card bg-body border rounded-4 shadow-lg w-100" style="max-width: 680px; max-height: 90vh; overflow-y: auto;">
            <form class="d-flex flex-column gap-3 p-3 p-sm-4" @submit.prevent="submitAnnouncement()">
              <div class="d-flex align-items-center justify-content-between border-bottom pb-2">
                <h3 class="h6 fw-bold mb-0" x-text="editingId ? 'Редактирование анонса' : 'Новый анонс'"></h3>
                <button
                  type="button"
                  class="btn-close"
                  aria-label="Закрыть"
                  :disabled="submitting"
                  @click="closeModal()"
                ></button>
              </div>

              <template x-if="error">
                <div class="alert alert-danger py-2 px-3 small mb-0" role="alert" x-text="error"></div>
              </template>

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

              <!-- Напоминания -->
              <section class="card bg-body-tertiary border rounded-3">
                <div class="card-header bg-transparent border-bottom d-flex align-items-center justify-content-between py-2">
                  <h4 class="h6 fw-bold mb-0">Напоминания</h4>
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
                <div class="card-body d-flex flex-column gap-2 py-2">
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

              <!-- Режим публикации -->
              <section class="card bg-body-tertiary border rounded-3">
                <div class="card-header bg-transparent border-bottom py-2">
                  <h4 class="h6 fw-bold mb-0">Публикация</h4>
                </div>
                <div class="card-body d-flex flex-column gap-2 py-2">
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
                </div>
              </section>

              <div class="d-flex flex-wrap justify-content-end gap-2 pt-1">
                <button
                  type="button"
                  class="btn btn-outline-secondary btn-sm"
                  :disabled="submitting"
                  @click="closeModal()"
                >
                  Отмена
                </button>
                <button
                  type="submit"
                  class="btn btn-sm px-3"
                  :class="publishMode === 'scheduled' ? 'btn-primary' : 'btn-success'"
                  :data-settings-action="publishMode === 'scheduled' ? 'schedule-announcement' : 'publish-announcement'"
                  :disabled="submitting"
                >
                  <span x-show="!submitting" x-text="publishMode === 'scheduled' ? 'Запланировать' : 'Опубликовать сейчас'"></span>
                  <span x-show="submitting">Сохранение...</span>
                </button>
              </div>
            </form>
          </div>
        </div>
      </template>
    </div>
  `;
}