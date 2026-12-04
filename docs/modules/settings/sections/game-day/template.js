import { escapeHtml } from "../../../../shared/ui/layout.js";

export function renderGamesLoadingTemplate() {
  return `
    <div class="container px-0">
      <div class="d-flex align-items-center justify-content-between mb-3">
        <h3 class="h4 fw-bold mb-0">Игровые дни</h3>
      </div>
      <div class="card bg-body-tertiary border rounded-4">
        <div class="card-body d-flex align-items-center gap-2 text-body-secondary">
          <span class="spinner-border spinner-border-sm" role="status" aria-hidden="true"></span>
          <span>Загрузка...</span>
        </div>
      </div>
    </div>
  `;
}

export function renderGamesErrorTemplate(loadError) {
  return `
    <div class="container px-0">
      <h3 class="h4 fw-bold mb-3">Игровые дни</h3>
      <div class="alert alert-danger border rounded-4 mb-0" role="alert">
        Не удалось загрузить игры: ${escapeHtml(loadError)}
      </div>
    </div>
  `;
}

export function renderGamesContentTemplate() {
  return `
    <div
      class="container px-0 d-flex flex-column gap-3"
      x-data="gamesView()"
      x-init="init()"
      @shell:step-back.window="handleStepBack($event)"
    >
      <template x-if="errorMessage">
        <div class="alert alert-danger border rounded-4 mb-0" role="alert" x-text="errorMessage"></div>
      </template>

      <template x-if="statusMessage">
        <div class="alert alert-success border rounded-4 mb-0" role="status" x-text="statusMessage"></div>
      </template>

      <!-- Уровень 3: Активности игроков внутри конкретной игры -->
      <template x-if="selectedDayId !== null && selectedSubGameId !== null">
        <div class="d-flex flex-column gap-3">
          <div class="d-flex align-items-center justify-content-between gap-2">
            <div>
              <h3 class="h5 fw-bold mb-0" x-text="selectedSubGame ? selectedSubGame.title : 'Активности игры'"></h3>
              <div class="small text-body-secondary">Активности игроков внутри игры</div>
            </div>
            <button type="button" class="btn btn-outline-secondary btn-sm" @click="backToSubGames()">
              ← Назад к играм
            </button>
          </div>

          <form class="card bg-body-tertiary border rounded-4" @submit.prevent="saveActivity()">
            <div class="card-header bg-transparent border-bottom pt-3 pb-2">
              <h4 class="h6 fw-bold mb-0" x-text="activityForm.editingId ? 'Редактировать активность' : 'Добавить активность'"></h4>
            </div>
            <div class="card-body">
              <div class="row g-2 align-items-end">
                <div class="col-12 col-sm-5">
                  <label class="form-label small text-body-secondary mb-1">Игрок</label>
                  <input
                    type="text"
                    class="form-control form-control-sm"
                    x-model="activityForm.playerName"
                    placeholder="Имя или @username"
                    :disabled="savingActivity"
                  />
                </div>
                <div class="col-8 col-sm-4">
                  <label class="form-label small text-body-secondary mb-1">Активность</label>
                  <input
                    type="text"
                    class="form-control form-control-sm"
                    x-model="activityForm.title"
                    placeholder="Например: Атака / Эйс / Блок"
                    :disabled="savingActivity"
                  />
                </div>
                <div class="col-4 col-sm-3">
                  <label class="form-label small text-body-secondary mb-1">Баллы</label>
                  <input
                    type="number"
                    step="any"
                    class="form-control form-control-sm"
                    x-model.number="activityForm.points"
                    :disabled="savingActivity"
                  />
                </div>
                <div class="col-12 d-flex justify-content-end gap-2 pt-1">
                  <button
                    type="button"
                    class="btn btn-outline-secondary btn-sm"
                    x-show="activityForm.editingId"
                    :disabled="savingActivity"
                    @click="resetActivityForm()"
                  >
                    Отмена
                  </button>
                  <button type="submit" class="btn btn-primary btn-sm px-3" :disabled="savingActivity">
                    <span x-show="savingActivity" class="spinner-border spinner-border-sm me-1" role="status" aria-hidden="true"></span>
                    <span x-text="activityForm.editingId ? 'Сохранить' : 'Добавить'"></span>
                  </button>
                </div>
              </div>
            </div>
          </form>

          <section class="card bg-body-tertiary border rounded-4">
            <div class="card-header bg-transparent border-bottom pt-3 pb-2">
              <h4 class="h6 fw-bold mb-0">Активности игроков</h4>
            </div>
            <div class="card-body d-flex flex-column gap-2">
              <template x-if="loadingActivities">
                <div class="d-flex align-items-center justify-content-center gap-2 text-body-secondary py-3 small">
                  <span class="spinner-border spinner-border-sm" role="status" aria-hidden="true"></span>
                  <span>Загрузка активностей...</span>
                </div>
              </template>

              <template x-if="!loadingActivities && subGameActivities.length === 0">
                <div class="text-center text-body-secondary py-3 small">
                  Активности пока не добавлены
                </div>
              </template>

              <template x-for="act in subGameActivities" :key="String(act.id)">
                <div class="border rounded-3 p-3 bg-body d-flex flex-column flex-sm-row align-items-sm-center justify-content-between gap-2">
                  <div>
                    <div class="fw-semibold small" x-text="act.title"></div>
                    <div class="small text-body-secondary">
                      <span x-text="act.playerName || 'Без игрока'"></span>
                      <span> · </span>
                      <span x-text="'Баллы: ' + act.points"></span>
                    </div>
                  </div>
                  <div class="d-flex align-items-center gap-2">
                    <button
                      type="button"
                      class="btn btn-outline-primary btn-sm"
                      :disabled="savingActivity || deletingActivityId !== null"
                      @click="startEditActivity(act)"
                    >
                      Редактировать
                    </button>
                    <button
                      type="button"
                      class="btn btn-outline-danger btn-sm"
                      :disabled="savingActivity || deletingActivityId !== null"
                      @click="deleteActivity(act)"
                    >
                      <span x-show="deletingActivityId === String(act.id)" class="spinner-border spinner-border-sm me-1" role="status" aria-hidden="true"></span>
                      <span>Удалить</span>
                    </button>
                  </div>
                </div>
              </template>
            </div>
          </section>
        </div>
      </template>

      <!-- Уровень 2: Игры внутри выбранного игрового дня -->
      <template x-if="selectedDayId !== null && selectedSubGameId === null">
        <div class="d-flex flex-column gap-3">
          <div class="d-flex align-items-center justify-content-between gap-2">
            <div>
              <h3 class="h5 fw-bold mb-0" x-text="selectedDay ? formatDate(selectedDay.date) : 'Игры дня'"></h3>
              <div class="small text-body-secondary">Игры внутри игрового дня</div>
            </div>
            <button type="button" class="btn btn-outline-secondary btn-sm" @click="backToGameDays()">
              ← Назад к дням
            </button>
          </div>

          <form class="card bg-body-tertiary border rounded-4" @submit.prevent="saveSubGame()">
            <div class="card-header bg-transparent border-bottom pt-3 pb-2">
              <h4 class="h6 fw-bold mb-0" x-text="subGameForm.editingId ? 'Редактировать игру' : 'Добавить игру'"></h4>
            </div>
            <div class="card-body">
              <div class="row g-2 align-items-end">
                <div class="col-12 col-sm-7">
                  <label class="form-label small text-body-secondary mb-1">Название игры</label>
                  <input
                    type="text"
                    class="form-control form-control-sm"
                    x-model="subGameForm.title"
                    placeholder="Например: Команда А — Команда Б"
                    :disabled="savingSubGame"
                  />
                </div>
                <div class="col-12 col-sm-5">
                  <label class="form-label small text-body-secondary mb-1">Счёт (необязательно)</label>
                  <input
                    type="text"
                    class="form-control form-control-sm"
                    x-model="subGameForm.score"
                    placeholder="Например: 18 : 14"
                    :disabled="savingSubGame"
                  />
                </div>
                <div class="col-12 d-flex justify-content-end gap-2 pt-1">
                  <button
                    type="button"
                    class="btn btn-outline-secondary btn-sm"
                    x-show="subGameForm.editingId"
                    :disabled="savingSubGame"
                    @click="resetSubGameForm()"
                  >
                    Отмена
                  </button>
                  <button type="submit" class="btn btn-primary btn-sm px-3" :disabled="savingSubGame">
                    <span x-show="savingSubGame" class="spinner-border spinner-border-sm me-1" role="status" aria-hidden="true"></span>
                    <span x-text="subGameForm.editingId ? 'Сохранить' : 'Добавить игру'"></span>
                  </button>
                </div>
              </div>
            </div>
          </form>

          <section class="card bg-body-tertiary border rounded-4">
            <div class="card-header bg-transparent border-bottom pt-3 pb-2">
              <h4 class="h6 fw-bold mb-0">Игры дня</h4>
            </div>
            <div class="card-body d-flex flex-column gap-2">
              <template x-if="subGames.length === 0">
                <div class="text-center text-body-secondary py-3 small">
                  В этом игровом дне пока нет игр
                </div>
              </template>

              <template x-for="subGame in subGames" :key="String(subGame.id)">
                <div class="border rounded-3 p-3 bg-body d-flex flex-column flex-sm-row align-items-sm-center justify-content-between gap-2">
                  <button
                    type="button"
                    class="btn btn-link text-start text-decoration-none p-0 d-flex flex-column flex-grow-1"
                    @click="openSubGame(subGame)"
                  >
                    <span class="fw-semibold text-body" x-text="subGame.title"></span>
                    <span class="small text-body-secondary" x-text="subGame.score ? 'Счёт: ' + subGame.score : 'Открыть активности игроков'"></span>
                  </button>

                  <div class="d-flex align-items-center gap-2">
                    <button
                      type="button"
                      class="btn btn-outline-primary btn-sm"
                      :disabled="savingSubGame || deletingSubGameId !== null"
                      @click.stop="startEditSubGame(subGame)"
                    >
                      Редактировать
                    </button>
                    <button
                      type="button"
                      class="btn btn-outline-danger btn-sm"
                      :disabled="savingSubGame || deletingSubGameId !== null"
                      @click.stop="deleteSubGame(subGame)"
                    >
                      <span x-show="deletingSubGameId === String(subGame.id)" class="spinner-border spinner-border-sm me-1" role="status" aria-hidden="true"></span>
                      <span>Удалить</span>
                    </button>
                  </div>
                </div>
              </template>
            </div>
          </section>
        </div>
      </template>

      <!-- Уровень 1: Список игровых дней с пометкой Активна / Завершена -->
      <template x-if="selectedDayId === null">
        <div class="d-flex flex-column gap-3">
          <div class="d-flex align-items-center justify-content-between gap-2">
            <h3 class="h4 fw-bold mb-0">Игровые дни</h3>
            <button
              type="button"
              class="btn btn-outline-secondary btn-sm"
              @click="reloadGames()"
              :disabled="loading"
            >
              <span x-show="loading" class="spinner-border spinner-border-sm me-1" role="status" aria-hidden="true"></span>
              <span>Обновить</span>
            </button>
          </div>

          <template x-if="showCreateForm">
            <form class="card bg-body-tertiary border rounded-4" @submit.prevent="createGame()">
              <div class="card-header bg-transparent border-bottom pt-3 pb-2">
                <h4 class="h6 fw-bold mb-0">Новый игровой день</h4>
              </div>
              <div class="card-body">
                <div class="row g-2 align-items-end">
                  <div class="col-12 col-sm-6 col-md-4">
                    <label class="form-label small text-body-secondary mb-1">Дата</label>
                    <input type="date" class="form-control form-control-sm" x-model="form.date" required />
                  </div>
                  <div class="col-6 col-sm-3 col-md-2">
                    <label class="form-label small text-body-secondary mb-1">Начало</label>
                    <input type="time" class="form-control form-control-sm" x-model="form.start_time" required />
                  </div>
                  <div class="col-6 col-sm-3 col-md-2">
                    <label class="form-label small text-body-secondary mb-1">Конец</label>
                    <input type="time" class="form-control form-control-sm" x-model="form.end_time" required />
                  </div>
                  <div class="col-6 col-sm-4 col-md-2">
                    <label class="form-label small text-body-secondary mb-1">Взнос</label>
                    <input type="number" min="0" step="100" class="form-control form-control-sm" x-model.number="form.entry_fee" placeholder="Взнос" />
                  </div>
                  <div class="col-6 col-sm-4 col-md-2">
                    <label class="form-label small text-body-secondary mb-1">Лимит</label>
                    <input type="number" min="1" max="60" class="form-control form-control-sm" x-model.number="form.player_limit" placeholder="Лимит" />
                  </div>
                  <div class="col-12 col-sm-4 col-md-12 d-flex justify-content-end pt-1">
                    <button type="submit" class="btn btn-primary btn-sm px-4" :disabled="creating">
                      <span x-show="creating" class="spinner-border spinner-border-sm me-1" role="status" aria-hidden="true"></span>
                      <span>Создать</span>
                    </button>
                  </div>
                </div>
              </div>
            </form>
          </template>

          <template x-if="!loading && games.length === 0">
            <div class="card bg-body-tertiary border rounded-4">
              <div class="card-body text-center text-body-secondary py-4">
                Игры не найдены
              </div>
            </div>
          </template>

          <div class="d-flex flex-column gap-2" x-show="!loading && games.length > 0">
            <template x-for="g in games" :key="String(g.id)">
              <div class="card bg-body-tertiary border rounded-4">
                <div class="card-body d-flex flex-column flex-md-row align-items-md-center justify-content-between gap-3 py-3">
                  <button
                    type="button"
                    class="btn btn-link text-start text-decoration-none p-0 d-flex flex-column flex-grow-1"
                    @click="openGameDay(g)"
                  >
                    <div class="d-flex flex-wrap align-items-center gap-2">
                      <strong class="text-body" x-text="formatDate(g.date)"></strong>
                      <span class="text-body-secondary small" x-text="formatTimeRange(g.start_time, g.end_time)"></span>
                      <span class="badge" :class="dayStatusBadgeClass(g)" x-text="formatDayStatusLabel(g)"></span>
                      <span class="badge text-bg-success" x-show="g._canEdit">Редактор</span>
                    </div>
                  </button>

                  <button
                    type="button"
                    class="btn btn-primary btn-sm"
                    @click="openGameDay(g)"
                  >
                    Открыть игры
                  </button>
                </div>
              </div>
            </template>
          </div>
        </div>
      </template>
    </div>
  `;
}