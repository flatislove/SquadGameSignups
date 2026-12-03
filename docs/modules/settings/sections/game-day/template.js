export function renderGameDayTemplate() {
  return `
    <div
      class="d-flex flex-column gap-3"
      x-data="settingsGameDaySection()"
      @shell:step-back.window="handleStepBack($event)"
      @keydown.escape.window="if (activityFormOpen) cancelActivityForm(); else if (gameFormOpen) cancelGameForm(); else if (level === 3) backToDayGames(); else if (level === 2) backToGameDays();"
    >
      <!-- Уровень 3: Активности игроков внутри игры -->
      <template x-if="level === 3 && selectedDay && selectedGame">
        <section class="card bg-body-tertiary border rounded-4">
          <div class="card-header bg-transparent border-bottom d-flex align-items-center justify-content-between gap-2 pt-3 pb-2">
            <div>
              <h3 class="h6 fw-bold mb-0" x-text="selectedGameTitle"></h3>
              <p class="small text-body-secondary mb-0">
                <span x-text="selectedDayTitle"></span>
                <span> · Активности игроков</span>
              </p>
            </div>
            <button
              type="button"
              class="btn btn-outline-secondary btn-sm"
              data-settings-action="back-to-day-games"
              @click="backToDayGames()"
            >
              ← К играм дня
            </button>
          </div>

          <div class="card-body d-flex flex-column gap-3">
            <!-- Верхний блок: Добавить активность -->
            <div class="p-3 rounded-3 bg-body border d-flex flex-column gap-2">
              <div class="d-flex align-items-center justify-content-between gap-2">
                <div class="small fw-semibold" x-text="activityForm.id ? 'Редактировать активность' : 'Добавить активность'"></div>
                <button
                  type="button"
                  class="btn btn-primary btn-sm"
                  x-show="!activityFormOpen"
                  @click="openCreateActivityForm()"
                >
                  + Добавить активность
                </button>
              </div>

              <template x-if="activityFormOpen">
                <form class="d-flex flex-column gap-2 pt-2 border-top" @submit.prevent="saveActivityForm()">
                  <template x-if="activityFormError">
                    <div class="alert alert-danger py-2 px-3 small mb-0" x-text="activityFormError"></div>
                  </template>

                  <div class="row g-2">
                    <div class="col-12 col-sm-5">
                      <label class="form-label small text-body-secondary mb-1">Активность</label>
                      <input
                        type="text"
                        class="form-control form-control-sm"
                        placeholder="Например: Атака / Подача / Пас"
                        list="gameActivitiesCatalog"
                        x-model="activityForm.title"
                        :disabled="savingActivityForm"
                        required
                      />
                      <datalist id="gameActivitiesCatalog">
                        <template x-for="act in availableActivities" :key="String(act.id ?? act.title ?? act.name)">
                          <option :value="act.title || act.name || ''"></option>
                        </template>
                      </datalist>
                    </div>

                    <div class="col-12 col-sm-4">
                      <label class="form-label small text-body-secondary mb-1">Игрок</label>
                      <input
                        type="text"
                        class="form-control form-control-sm"
                        placeholder="Имя игрока"
                        list="gamePlayersCatalog"
                        x-model="activityForm.playerName"
                        :disabled="savingActivityForm"
                      />
                      <datalist id="gamePlayersCatalog">
                        <template x-for="pl in availablePlayers" :key="String(pl.id ?? pl.name)">
                          <option :value="pl.name || pl.full_name || pl.first_name || ''"></option>
                        </template>
                      </datalist>
                    </div>

                    <div class="col-12 col-sm-3">
                      <label class="form-label small text-body-secondary mb-1">Показатель / баллы</label>
                      <input
                        type="number"
                        step="any"
                        class="form-control form-control-sm"
                        x-model.number="activityForm.points"
                        :disabled="savingActivityForm"
                      />
                    </div>
                  </div>

                  <div class="d-flex justify-content-end gap-2 pt-1">
                    <button
                      type="button"
                      class="btn btn-outline-secondary btn-sm"
                      :disabled="savingActivityForm"
                      @click="cancelActivityForm()"
                    >
                      Отмена
                    </button>
                    <button
                      type="submit"
                      class="btn btn-primary btn-sm px-3"
                      :disabled="savingActivityForm"
                    >
                      <span x-show="!savingActivityForm">Сохранить</span>
                      <span x-show="savingActivityForm">Сохранение...</span>
                    </button>
                  </div>
                </form>
              </template>
            </div>

            <!-- Нижний блок: Список активностей -->
            <div class="d-flex flex-column gap-2">
              <template x-if="gameActivities.length === 0">
                <div class="text-center text-body-secondary py-3 small">
                  Активности игроков в этой игре пока не добавлены
                </div>
              </template>

              <template x-for="act in gameActivities" :key="String(act.id)">
                <div class="d-flex flex-column flex-sm-row align-items-sm-center justify-content-between gap-2 p-3 rounded-3 bg-body border">
                  <div>
                    <div class="fw-semibold" x-text="act.title"></div>
                    <div class="small text-body-secondary">
                      <span x-text="act.playerName ? ('Игрок: ' + act.playerName) : 'Игрок не указан'"></span>
                      <span x-text="' · Баллы: ' + (act.points ?? 0)"></span>
                    </div>
                  </div>

                  <div class="d-flex align-items-center gap-2">
                    <button
                      type="button"
                      class="btn btn-outline-primary btn-sm"
                      @click="startEditActivity(act)"
                    >
                      Редактировать
                    </button>
                    <button
                      type="button"
                      class="btn btn-outline-danger btn-sm"
                      :disabled="deletingActivityId === String(act.id)"
                      @click="deleteActivity(act)"
                    >
                      <span x-show="deletingActivityId === String(act.id)" class="spinner-border spinner-border-sm me-1" role="status" aria-hidden="true"></span>
                      <span>Удалить</span>
                    </button>
                  </div>
                </div>
              </template>
            </div>
          </div>
        </section>
      </template>

      <!-- Уровень 2: Игры внутри игрового дня -->
      <template x-if="level === 2 && selectedGameDayId !== null">
        <section class="card bg-body-tertiary border rounded-4">
          <div class="card-header bg-transparent border-bottom d-flex align-items-center justify-content-between gap-2 pt-3 pb-2">
            <div>
              <h3 class="h6 fw-bold mb-0" x-text="selectedDayTitle"></h3>
              <p class="small text-body-secondary mb-0">Игры игрового дня</p>
            </div>
            <button
              type="button"
              class="btn btn-outline-secondary btn-sm"
              data-settings-action="back-to-gamedays"
              @click="backToGameDays()"
            >
              ← К игровым дням
            </button>
          </div>

          <div class="card-body d-flex flex-column gap-3">
            <!-- Сверху — блок «Добавить игру» -->
            <div class="p-3 rounded-3 bg-body border d-flex flex-column gap-2">
              <div class="d-flex align-items-center justify-content-between gap-2">
                <div class="small fw-semibold" x-text="gameForm.id ? 'Редактировать игру' : 'Добавить игру'"></div>
                <button
                  type="button"
                  class="btn btn-primary btn-sm"
                  x-show="!gameFormOpen"
                  @click="openCreateGameForm()"
                >
                  + Добавить игру
                </button>
              </div>

              <template x-if="gameFormOpen">
                <form class="d-flex flex-column gap-2 pt-2 border-top" @submit.prevent="saveGameForm()">
                  <template x-if="gameFormError">
                    <div class="alert alert-danger py-2 px-3 small mb-0" x-text="gameFormError"></div>
                  </template>

                  <div class="row g-2">
                    <div class="col-12 col-sm-6">
                      <label class="form-label small text-body-secondary mb-1">Название игры</label>
                      <input
                        type="text"
                        class="form-control form-control-sm"
                        placeholder="Например: Сет 1 / Команда А — Команда Б"
                        x-model="gameForm.title"
                        :disabled="savingGameForm"
                        required
                      />
                    </div>
                    <div class="col-6 col-sm-3">
                      <label class="form-label small text-body-secondary mb-1">Начало</label>
                      <input
                        type="time"
                        class="form-control form-control-sm"
                        x-model="gameForm.startTime"
                        :disabled="savingGameForm"
                      />
                    </div>
                    <div class="col-6 col-sm-3">
                      <label class="form-label small text-body-secondary mb-1">Окончание</label>
                      <input
                        type="time"
                        class="form-control form-control-sm"
                        x-model="gameForm.endTime"
                        :disabled="savingGameForm"
                      />
                    </div>
                  </div>

                  <div class="row g-2">
                    <div class="col-6">
                      <label class="form-label small text-body-secondary mb-1">Счёт</label>
                      <input
                        type="text"
                        class="form-control form-control-sm"
                        placeholder="Например: 18 : 14"
                        x-model="gameForm.score"
                        :disabled="savingGameForm"
                      />
                    </div>
                    <div class="col-6">
                      <label class="form-label small text-body-secondary mb-1">Статус</label>
                      <select
                        class="form-select form-select-sm"
                        x-model="gameForm.status"
                        :disabled="savingGameForm"
                      >
                        <option value="active">Активна</option>
                        <option value="closed">Завершена</option>
                      </select>
                    </div>
                  </div>

                  <div class="d-flex justify-content-end gap-2 pt-1">
                    <button
                      type="button"
                      class="btn btn-outline-secondary btn-sm"
                      :disabled="savingGameForm"
                      @click="cancelGameForm()"
                    >
                      Отмена
                    </button>
                    <button
                      type="submit"
                      class="btn btn-primary btn-sm px-3"
                      :disabled="savingGameForm"
                    >
                      <span x-show="!savingGameForm">Сохранить</span>
                      <span x-show="savingGameForm">Сохранение...</span>
                    </button>
                  </div>
                </form>
              </template>
            </div>

            <!-- Список игр внутри игрового дня -->
            <template x-if="dayGames.length === 0">
              <div class="text-center text-body-secondary py-3 small">
                Игры в этом игровом дне пока не добавлены
              </div>
            </template>

            <template x-for="match in dayGames" :key="String(match.id)">
              <div class="d-flex flex-column flex-sm-row align-items-sm-center justify-content-between gap-2 p-3 rounded-3 bg-body border">
                <button
                  type="button"
                  class="btn btn-link text-start text-decoration-none p-0 d-flex flex-column flex-grow-1"
                  @click="openGameActivities(match)"
                >
                  <span class="fw-semibold text-body" x-text="match.title"></span>
                  <span class="small text-body-secondary" x-text="match.meta"></span>
                </button>

                <div class="d-flex flex-wrap align-items-center gap-2">
                  <span
                    class="badge"
                    :class="(match.status === 'closed' || match.status === 'finished') ? 'text-bg-secondary' : 'text-bg-success'"
                    x-text="(match.status === 'closed' || match.status === 'finished') ? 'Завершена' : 'Активна'"
                  ></span>
                  <button
                    type="button"
                    class="btn btn-outline-primary btn-sm"
                    @click.stop="startEditGame(match)"
                  >
                    Редактировать
                  </button>
                  <button
                    type="button"
                    class="btn btn-outline-danger btn-sm"
                    :disabled="deletingGameId === String(match.id)"
                    @click.stop="deleteGame(match)"
                  >
                    <span x-show="deletingGameId === String(match.id)" class="spinner-border spinner-border-sm me-1" role="status" aria-hidden="true"></span>
                    <span>Удалить</span>
                  </button>
                </div>
              </div>
            </template>
          </div>
        </section>
      </template>

      <!-- Уровень 1: Игровые дни -->
      <template x-if="level === 1 && selectedGameDayId === null">
        <div class="d-flex flex-column gap-3">
          <section class="card bg-body-tertiary border rounded-4">
            <div class="card-header bg-transparent border-bottom pt-3 pb-2">
              <h3 class="h6 fw-bold mb-0">Игровые дни</h3>
            </div>
            <div class="card-body d-flex flex-column gap-2">
              <template x-if="games.length === 0">
                <div class="text-center text-body-secondary py-3 small">
                  Игровых дней пока нет
                </div>
              </template>

              <template x-for="g in games" :key="g._gid">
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
                    <span class="small text-body-secondary" x-text="g._meta || 'Открыть игры дня'"></span>
                  </button>

                  <div class="d-flex flex-wrap align-items-center gap-2">
                    <span
                      class="badge"
                      :class="g._closed ? 'text-bg-secondary' : 'text-bg-success'"
                      x-text="g._closed ? 'Завершена' : 'Активна'"
                    ></span>

                    <template x-if="!g._closed && confirmCloseId === g._gid">
                      <div class="d-flex flex-wrap align-items-center gap-2">
                        <span class="small text-warning" x-text="'Завершить «' + g._title + '»?'"></span>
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

                    <template x-if="!g._closed && confirmCloseId !== g._gid">
                      <button
                        type="button"
                        class="btn btn-outline-danger btn-sm"
                        data-settings-action="ask-close-game"
                        :data-game-id="g._gid"
                        @click="askCloseGame(g._gid)"
                      >
                        Завершить
                      </button>
                    </template>
                  </div>
                </div>
              </template>
            </div>
          </section>
        </div>
      </template>
    </div>
  `;
}