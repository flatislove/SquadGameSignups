export function renderGameDayTemplate() {
  return `
    <div
      class="d-flex flex-column gap-3"
      x-data="settingsGameDaySection()"
      @shell:step-back.window="handleStepBack($event)"
      @keydown.escape.window="if (matchModalOpen) closeMatchModal(); else if (activitiesModalOpen) closeActivitiesModal();"
    >
      <template x-if="selectedGameDayId !== null">
        <section class="card bg-body-tertiary border rounded-4">
          <div class="card-header bg-transparent border-bottom d-flex align-items-center justify-content-between gap-2 pt-3 pb-2">
            <div>
              <h3 class="h6 fw-bold mb-0" x-text="selectedDayTitle"></h3>
              <p class="small text-body-secondary mb-0">Матчи выбранной игры</p>
            </div>
            <button
              type="button"
              class="btn btn-outline-secondary btn-sm"
              data-settings-action="back-to-gamedays"
              @click="backToGameDays()"
            >
              ← К списку игр
            </button>
          </div>

          <div class="card-body d-flex flex-column gap-2">
            <template x-if="!selectedDay || !selectedDay._matches || selectedDay._matches.length === 0">
              <div class="text-center text-body-secondary py-3 small">
                Матчи для этой игры пока не добавлены
              </div>
            </template>

            <template x-for="match in (selectedDay ? selectedDay._matches : [])" :key="match.id">
              <div class="d-flex flex-column flex-sm-row align-items-sm-center justify-content-between gap-2 p-3 rounded-3 bg-body border">
                <button
                  type="button"
                  class="btn btn-link text-start text-decoration-none p-0 d-flex flex-column flex-grow-1"
                  @click="openMatchActivitiesModal(match)"
                >
                  <span class="fw-semibold text-body" x-text="match.title"></span>
                  <span class="small text-body-secondary" x-text="match.meta"></span>
                </button>

                <div class="d-flex align-items-center gap-2">
                  <span class="badge text-bg-secondary" x-text="match.statusText"></span>
                  <button
                    type="button"
                    class="btn btn-outline-primary btn-sm"
                    @click.stop="openEditMatchModal(match)"
                  >
                    Редактировать
                  </button>
                  <button
                    type="button"
                    class="btn btn-outline-secondary btn-sm"
                    @click.stop="openMatchActivitiesModal(match)"
                  >
                    Активности
                  </button>
                </div>
              </div>
            </template>
          </div>
        </section>
      </template>

      <template x-if="selectedGameDayId === null">
        <div class="d-flex flex-column gap-3">
          <section class="card bg-body-tertiary border rounded-4" x-show="activeGames.length > 0">
            <div class="card-header bg-transparent border-bottom pt-3 pb-2">
              <h3 class="h6 fw-bold mb-0">Актуальные игры</h3>
            </div>
            <div class="card-body d-flex flex-column gap-2">
              <template x-for="g in activeGames" :key="g._gid">
                <div
                  class="d-flex flex-column flex-md-row align-items-md-center justify-content-between gap-2 p-3 rounded-3 bg-body border"
                  :data-game-id="g._gid"
                >
                  <button
                    type="button"
                    class="btn btn-link text-start text-decoration-none p-0 d-flex flex-column flex-grow-1"
                    data-settings-action="open-gameday"
                    :data-game-id="g._gid"
                    @click="openGameDay(g._gid)"
                  >
                    <span class="fw-semibold text-body" x-text="g._title"></span>
                    <span class="small text-body-secondary" x-text="g._meta || 'Открыть матчи игры'"></span>
                  </button>

                  <template x-if="confirmCloseId === g._gid">
                    <div class="d-flex flex-wrap align-items-center gap-2">
                      <span class="small text-warning" x-text="'Закрыть игру «' + g._title + '»?'"></span>
                      <button
                        type="button"
                        class="btn btn-outline-secondary btn-sm"
                        data-settings-action="cancel-close-game"
                        @click="cancelCloseGame()"
                      >
                        Отмена
                      </button>
                      <button
                        type="button"
                        class="btn btn-danger btn-sm"
                        data-settings-action="confirm-close-game"
                        :data-game-id="g._gid"
                        @click="confirmCloseGame(g._gid)"
                      >
                        Подтвердить
                      </button>
                    </div>
                  </template>

                  <template x-if="confirmCloseId !== g._gid">
                    <button
                      type="button"
                      class="btn btn-outline-danger btn-sm"
                      data-settings-action="ask-close-game"
                      :data-game-id="g._gid"
                      @click="askCloseGame(g._gid)"
                    >
                      Закрыть
                    </button>
                  </template>
                </div>
              </template>
            </div>
          </section>

          <section class="card bg-body-tertiary border rounded-4">
            <div class="card-header bg-transparent border-bottom pt-3 pb-2">
              <h3 class="h6 fw-bold mb-0">Закрытые игры</h3>
            </div>
            <div class="card-body d-flex flex-column gap-2">
              <template x-if="closedGames.length === 0">
                <div class="text-center text-body-secondary py-3 small">
                  Закрытых игр пока нет
                </div>
              </template>

              <template x-for="g in closedGames" :key="g._gid">
                <div
                  class="d-flex align-items-center justify-content-between gap-2 p-3 rounded-3 bg-body border"
                  :data-game-id="g._gid"
                >
                  <button
                    type="button"
                    class="btn btn-link text-start text-decoration-none p-0 d-flex flex-column flex-grow-1"
                    data-settings-action="open-gameday"
                    :data-game-id="g._gid"
                    @click="openGameDay(g._gid)"
                  >
                    <span class="fw-semibold text-body" x-text="g._title"></span>
                    <span class="small text-body-secondary" x-text="g._meta || 'Открыть матчи игры'"></span>
                  </button>
                  <span class="badge text-bg-secondary">Закрыта</span>
                </div>
              </template>
            </div>
          </section>
        </div>
      </template>

      <!-- Попап редактирования матча -->
      <template x-if="matchModalOpen">
        <div
          role="dialog"
          aria-modal="true"
          class="position-fixed top-0 start-0 w-100 h-100 d-flex align-items-center justify-content-center p-3"
          style="background: rgba(0, 0, 0, 0.55); z-index: 1055;"
          @click.self="closeMatchModal()"
        >
          <div class="card bg-body border rounded-4 shadow-lg w-100" style="max-width: 520px;">
            <form class="d-flex flex-column gap-3 p-3 p-sm-4" @submit.prevent="saveMatchModal()">
              <div class="d-flex align-items-center justify-content-between border-bottom pb-2">
                <h4 class="h6 fw-bold mb-0">Редактирование матча</h4>
                <button type="button" class="btn-close" aria-label="Закрыть" @click="closeMatchModal()"></button>
              </div>

              <template x-if="matchError">
                <div class="alert alert-danger py-2 px-3 small mb-0" x-text="matchError"></div>
              </template>

              <div>
                <label class="form-label small text-body-secondary mb-1">Название матча</label>
                <input type="text" class="form-control form-control-sm" x-model="matchTitle" :disabled="savingMatch" />
              </div>

              <div class="row g-2">
                <div class="col-6">
                  <label class="form-label small text-body-secondary mb-1">Начало</label>
                  <input type="time" class="form-control form-control-sm" x-model="matchStartTime" :disabled="savingMatch" />
                </div>
                <div class="col-6">
                  <label class="form-label small text-body-secondary mb-1">Окончание</label>
                  <input type="time" class="form-control form-control-sm" x-model="matchEndTime" :disabled="savingMatch" />
                </div>
              </div>

              <div class="row g-2">
                <div class="col-6">
                  <label class="form-label small text-body-secondary mb-1">Счёт</label>
                  <input type="text" class="form-control form-control-sm" x-model="matchScore" placeholder="Например: 18 : 14" :disabled="savingMatch" />
                </div>
                <div class="col-6">
                  <label class="form-label small text-body-secondary mb-1">Статус</label>
                  <select class="form-select form-select-sm" x-model="matchStatus" :disabled="savingMatch">
                    <option value="active">Активен</option>
                    <option value="closed">Завершён</option>
                  </select>
                </div>
              </div>

              <div class="d-flex justify-content-end gap-2 pt-1">
                <button type="button" class="btn btn-outline-secondary btn-sm" :disabled="savingMatch" @click="closeMatchModal()">
                  Отмена
                </button>
                <button type="submit" class="btn btn-primary btn-sm px-3" :disabled="savingMatch">
                  <span x-show="!savingMatch">Сохранить</span>
                  <span x-show="savingMatch">Сохранение...</span>
                </button>
              </div>
            </form>
          </div>
        </div>
      </template>

      <!-- Попап редактирования активностей в матче -->
      <template x-if="activitiesModalOpen">
        <div
          role="dialog"
          aria-modal="true"
          class="position-fixed top-0 start-0 w-100 h-100 d-flex align-items-center justify-content-center p-3"
          style="background: rgba(0, 0, 0, 0.55); z-index: 1055;"
          @click.self="closeActivitiesModal()"
        >
          <div class="card bg-body border rounded-4 shadow-lg w-100" style="max-width: 620px; max-height: 90vh; overflow-y: auto;">
            <div class="d-flex flex-column gap-3 p-3 p-sm-4">
              <div class="d-flex align-items-center justify-content-between border-bottom pb-2">
                <div>
                  <h4 class="h6 fw-bold mb-0">Активности матча</h4>
                  <div class="small text-body-secondary" x-text="activeMatch ? activeMatch.title : ''"></div>
                </div>
                <button type="button" class="btn-close" aria-label="Закрыть" @click="closeActivitiesModal()"></button>
              </div>

              <template x-if="activitiesError">
                <div class="alert alert-danger py-2 px-3 small mb-0" x-text="activitiesError"></div>
              </template>

              <div class="border rounded-3 p-2 p-sm-3 bg-body-tertiary d-flex flex-column gap-2">
                <div class="small fw-semibold">Добавить активность</div>
                <div class="row g-2">
                  <div class="col-12 col-sm-5">
                    <input
                      type="text"
                      class="form-control form-control-sm"
                      x-model="newActivityTitle"
                      placeholder="Название активности"
                      list="matchActivitiesCatalog"
                    />
                    <datalist id="matchActivitiesCatalog">
                      <template x-for="act in availableActivities" :key="String(act.id ?? act.title ?? act.name)">
                        <option :value="act.title || act.name || ''"></option>
                      </template>
                    </datalist>
                  </div>
                  <div class="col-8 col-sm-4">
                    <input
                      type="text"
                      class="form-control form-control-sm"
                      x-model="newActivityPlayer"
                      placeholder="Игрок"
                      list="matchPlayersCatalog"
                    />
                    <datalist id="matchPlayersCatalog">
                      <template x-for="pl in availablePlayers" :key="String(pl.id ?? pl.name)">
                        <option :value="pl.name || pl.first_name || ''"></option>
                      </template>
                    </datalist>
                  </div>
                  <div class="col-4 col-sm-3 d-flex gap-1">
                    <input
                      type="number"
                      step="any"
                      class="form-control form-control-sm"
                      x-model.number="newActivityPoints"
                      placeholder="Баллы"
                    />
                    <button
                      type="button"
                      class="btn btn-outline-primary btn-sm px-2"
                      @click="addMatchActivity()"
                    >
                      +
                    </button>
                  </div>
                </div>
              </div>

              <div class="d-flex flex-column gap-2">
                <template x-if="matchActivitiesDraft.length === 0">
                  <div class="text-center text-body-secondary py-3 small">
                    В этом матче пока нет активностей
                  </div>
                </template>

                <template x-for="act in matchActivitiesDraft" :key="String(act.id)">
                  <div class="row g-2 align-items-center border rounded-3 p-2 bg-body">
                    <div class="col-12 col-sm-5">
                      <input type="text" class="form-control form-control-sm" x-model="act.title" />
                    </div>
                    <div class="col-7 col-sm-4">
                      <input type="text" class="form-control form-control-sm" x-model="act.playerName" placeholder="Игрок" />
                    </div>
                    <div class="col-3 col-sm-2">
                      <input type="number" step="any" class="form-control form-control-sm" x-model.number="act.points" />
                    </div>
                    <div class="col-2 col-sm-1 d-flex justify-content-end">
                      <button
                        type="button"
                        class="btn btn-outline-danger btn-sm px-2"
                        title="Удалить"
                        @click="removeMatchActivity(act.id)"
                      >
                        ×
                      </button>
                    </div>
                  </div>
                </template>
              </div>

              <div class="d-flex justify-content-end gap-2 pt-1">
                <button type="button" class="btn btn-outline-secondary btn-sm" :disabled="savingActivities" @click="closeActivitiesModal()">
                  Отмена
                </button>
                <button type="button" class="btn btn-success btn-sm px-3" :disabled="savingActivities" @click="saveMatchActivities()">
                  <span x-show="!savingActivities">Сохранить активности</span>
                  <span x-show="savingActivities">Сохранение...</span>
                </button>
              </div>
            </div>
          </div>
        </div>
      </template>
    </div>
  `;
}