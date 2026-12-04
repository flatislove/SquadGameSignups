export function renderLiveGameTemplate() {
  return `
    <div x-data="liveGameController()" x-init="init()" class="w-100">
      <!-- ПОПАП / ОКНО ВЫБОРА АКТУАЛЬНОЙ ИГРЫ ГРУППЫ -->
      <div
        x-show="step === 'select' && (typeof pickerOpen === 'undefined' || pickerOpen)"
        x-cloak
        @keydown.escape.window="typeof closePicker === 'function' ? closePicker() : (step = 'board')"
        @click.self="typeof closePicker === 'function' ? closePicker() : (step = 'board')"
        role="dialog"
        aria-modal="true"
        aria-label="Выбор игры"
        class="position-fixed top-0 start-0 w-100 h-100 d-flex align-items-center justify-content-center p-3"
        style="z-index: 1050; background: rgba(0, 0, 0, 0.55); backdrop-filter: blur(2px);"
      >
        <div
          class="card bg-body-tertiary border border-secondary-subtle rounded-4 shadow-lg w-100"
          style="max-width: 540px; max-height: 85dvh; display: flex; flex-direction: column;"
        >
          <div class="card-header bg-transparent border-bottom border-secondary-subtle d-flex align-items-center justify-content-between gap-2 py-3 px-3">
            <div>
              <h3 class="h6 fw-bold mb-0">Выберите игру</h3>
              <div class="small text-body-secondary">Актуальные игры и анонсы группы</div>
            </div>
            <button
              type="button"
              class="btn-close btn-close-white"
              aria-label="Закрыть"
              @click="typeof cancelPicker === 'function' ? cancelPicker() : (step = 'board')"
            ></button>
          </div>

          <div class="card-body p-3 d-flex flex-column gap-2" style="overflow-y: auto;">
            <template x-if="errorMsg">
              <div class="alert alert-danger py-2 px-3 small mb-0" x-text="errorMsg"></div>
            </template>

            <template x-if="loading && activeGames.length === 0">
              <div class="d-flex align-items-center gap-2 text-body-secondary small py-3">
                <span class="spinner-border spinner-border-sm" role="status" aria-hidden="true"></span>
                <span>Загрузка игр группы...</span>
              </div>
            </template>

            <template x-if="!loading && activeGames.length === 0">
              <div class="text-body-secondary small py-3">
                В выбранной группе сейчас нет актуальных игр.
              </div>
            </template>

            <template x-if="activeGames.length > 0">
              <div class="d-flex flex-column gap-2">
                <template
                  x-for="(g, idx) in activeGames"
                  :key="String(g.id ?? g.game_id ?? idx)"
                >
                  <button
                    type="button"
                    @click="selectedGameId = String(g.id ?? g.game_id ?? '')"
                    :class="String(selectedGameId) === String(g.id ?? g.game_id ?? '')
                      ? 'w-100 text-start p-3 rounded-3 border border-primary bg-primary bg-opacity-10 d-flex align-items-center justify-content-between gap-2'
                      : 'w-100 text-start p-3 rounded-3 border border-secondary-subtle bg-body d-flex align-items-center justify-content-between gap-2'"
                  >
                    <div class="min-w-0">
                      <div class="fw-semibold text-truncate" x-text="formatGameOption(g)"></div>
                      <div
                        class="small text-body-secondary"
                        x-show="Boolean(g.date || g.start_time || g.venue_name)"
                        x-text="typeof formatGameMeta === 'function' ? formatGameMeta(g) : [g.date, g.start_time].filter(Boolean).join(' · ')"
                      ></div>
                    </div>
                    <span
                      class="badge flex-shrink-0"
                      :class="String(selectedGameId) === String(g.id ?? g.game_id ?? '') ? 'text-bg-primary' : 'text-bg-secondary'"
                      x-text="String(selectedGameId) === String(g.id ?? g.game_id ?? '') ? 'Выбрано' : (typeof formatGameStatusLabel === 'function' ? formatGameStatusLabel(g.status) : (g.status || 'Активна'))"
                    ></span>
                  </button>
                </template>
              </div>
            </template>
          </div>

          <div class="card-footer bg-transparent border-top border-secondary-subtle d-flex align-items-center justify-content-end gap-2 py-2 px-3">
            <button
              type="button"
              @click="typeof cancelPicker === 'function' ? cancelPicker() : (step = 'board')"
              class="btn btn-outline-secondary btn-sm px-3"
            >
              Отмена
            </button>
            <button
              type="button"
              @click="applyGameSelection()"
              :disabled="!selectedGameId || loading"
              class="btn btn-primary btn-sm px-3 fw-semibold"
            >
              <span
                x-show="loading"
                class="spinner-border spinner-border-sm me-1"
                role="status"
                aria-hidden="true"
              ></span>
              Открыть игру
            </button>
          </div>
        </div>
      </div>

      <!-- ЭКРАН 2: Основной экран игры (счёт и логи) -->
      <section
        x-show="step === 'board'"
        x-cloak
        class="position-fixed top-0 start-0 w-100 bg-body text-body d-flex flex-column user-select-none"
        style="height: 100dvh; overflow: hidden; z-index: 1040;"
      >
        <!-- ВЕРХНЯЯ ПАНЕЛЬ ОСНОВНОГО ЭКРАНА -->
        <header
          class="d-flex align-items-center justify-content-between gap-2 px-2 py-1 border-bottom border-secondary-subtle bg-body-tertiary flex-shrink-0"
        >
          <div class="d-flex align-items-center gap-2 min-w-0">
            <button
              type="button"
              @click="backToSelector()"
              class="btn btn-outline-secondary btn-sm py-0 px-2"
            >
              ← Игры
            </button>
            <span class="small fw-medium text-truncate" x-text="currentGameTitle || 'Выберите игру'"></span>
          </div>

          <div class="d-flex align-items-center gap-1 flex-shrink-0">
            <button
              x-show="isAdminOrOwner"
              type="button"
              @click="openLineupsView()"
              class="btn btn-primary btn-sm py-0 px-2"
            >
              Составы
            </button>
            <button
              x-show="isAdminOrOwner"
              type="button"
              @click="finishGame()"
              :disabled="gameFinished"
              class="btn btn-outline-danger btn-sm py-0 px-2"
            >
              <span x-text="gameFinished ? 'Завершена' : 'Завершить игру'"></span>
            </button>
          </div>
        </header>

        <!-- ОСНОВНОЕ ПОЛЕ: СЧЁТ И ИГРОКИ -->
        <div class="row g-0 flex-grow-1" style="min-height: 0; overflow: hidden;">
          <!-- ЛЕВАЯ КОМАНДА -->
          <div class="col-6 h-100 d-flex flex-column border-end border-secondary-subtle" style="min-height: 0; overflow: hidden;">
            <div class="p-2 border-bottom border-secondary-subtle bg-body-tertiary d-flex flex-column gap-1 flex-shrink-0">
              <select
                x-model="leftTeamId"
                @change="onTeamChange('left', leftTeamId)"
                class="form-select form-select-sm"
              >
                <option value="">Левая команда</option>
                <template x-for="t in teams" :key="t.id">
                  <option :value="String(t.id)" x-text="t.name"></option>
                </template>
              </select>

              <button
                type="button"
                @click="substitutePlayer('left')"
                :disabled="!selectedLeftPlayerId"
                class="btn btn-outline-warning btn-sm py-1"
              >
                Замена
              </button>
            </div>

            <div
              @pointerdown="startSwipe($event, 'left')"
              @pointerup="endSwipe($event, 'left')"
              title="Свайп влево/вправо для изменения счёта"
              class="py-2 px-2 text-center border-bottom border-secondary-subtle bg-primary bg-opacity-10 flex-shrink-0"
              style="touch-action: none; cursor: ew-resize;"
            >
              <div class="text-secondary" style="font-size: 0.65rem; letter-spacing: 0.04em;">
                СЧЁТ ПАРТИИ (СВАЙП)
              </div>
              <div class="fs-2 fw-bold lh-1 text-primary mt-1" x-text="leftScore"></div>
            </div>

            <div class="flex-grow-1 p-1 d-flex flex-column gap-1" style="min-height: 0; overflow-y: auto;">
              <template x-for="p in leftPlayers" :key="p.id">
                <button
                  type="button"
                  @click="onPlayerClick('left', p)"
                  :class="selectedLeftPlayerId === String(p.id)
                    ? 'btn btn-primary btn-sm w-100 d-flex align-items-center justify-content-between text-start py-1 px-2'
                    : 'btn btn-outline-secondary btn-sm w-100 d-flex align-items-center justify-content-between text-start py-1 px-2'"
                >
                  <span class="text-truncate" x-text="p.name"></span>
                  <span
                    class="badge text-bg-dark ms-1"
                    x-show="Boolean((p.actionsCount || 0) > 0)"
                    x-text="p.actionsCount"
                  ></span>
                </button>
              </template>
            </div>
          </div>

          <!-- ПРАВАЯ КОМАНДА -->
          <div class="col-6 h-100 d-flex flex-column" style="min-height: 0; overflow: hidden;">
            <div class="p-2 border-bottom border-secondary-subtle bg-body-tertiary d-flex flex-column gap-1 flex-shrink-0">
              <select
                x-model="rightTeamId"
                @change="onTeamChange('right', rightTeamId)"
                class="form-select form-select-sm"
              >
                <option value="">Правая команда</option>
                <template x-for="t in teams" :key="t.id">
                  <option :value="String(t.id)" x-text="t.name"></option>
                </template>
              </select>

              <button
                type="button"
                @click="substitutePlayer('right')"
                :disabled="!selectedRightPlayerId"
                class="btn btn-outline-warning btn-sm py-1"
              >
                Замена
              </button>
            </div>

            <div
              @pointerdown="startSwipe($event, 'right')"
              @pointerup="endSwipe($event, 'right')"
              title="Свайп влево/вправо для изменения счёта"
              class="py-2 px-2 text-center border-bottom border-secondary-subtle bg-danger bg-opacity-10 flex-shrink-0"
              style="touch-action: none; cursor: ew-resize;"
            >
              <div class="text-secondary" style="font-size: 0.65rem; letter-spacing: 0.04em;">
                СЧЁТ ПАРТИИ (СВАЙП)
              </div>
              <div class="fs-2 fw-bold lh-1 text-danger mt-1" x-text="rightScore"></div>
            </div>

            <div class="flex-grow-1 p-1 d-flex flex-column gap-1" style="min-height: 0; overflow-y: auto;">
              <template x-for="p in rightPlayers" :key="p.id">
                <button
                  type="button"
                  @click="onPlayerClick('right', p)"
                  :class="selectedRightPlayerId === String(p.id)
                    ? 'btn btn-danger btn-sm w-100 d-flex align-items-center justify-content-between text-start py-1 px-2'
                    : 'btn btn-outline-secondary btn-sm w-100 d-flex align-items-center justify-content-between text-start py-1 px-2'"
                >
                  <span class="text-truncate" x-text="p.name"></span>
                  <span
                    class="badge text-bg-dark ms-1"
                    x-show="Boolean((p.actionsCount || 0) > 0)"
                    x-text="p.actionsCount"
                  ></span>
                </button>
              </template>
            </div>
          </div>
        </div>

        <!-- НИЖНЯЯ ЗОНА: ЛОГИ + ОТМЕНА + СТАРТ ПАРТИИ -->
        <div class="border-top border-secondary-subtle bg-body-tertiary p-2 d-flex flex-column gap-2 flex-shrink-0">
          <div
            class="border border-secondary-subtle rounded-3 bg-body px-2 py-1 small"
            style="height: 64px; overflow-y: auto;"
          >
            <template x-if="logs.length === 0">
              <div class="text-secondary small">Лог пуст</div>
            </template>
            <template x-for="entry in logs" :key="entry.id">
              <div class="d-flex align-items-center justify-content-between gap-2 small">
                <span class="text-truncate" x-text="entry.text"></span>
                <span class="text-secondary flex-shrink-0" style="font-size: 0.7rem;" x-text="entry.time"></span>
              </div>
            </template>
          </div>

          <button
            type="button"
            @click="undoLastAction()"
            :disabled="historyStack.length === 0"
            class="btn btn-secondary btn-sm w-100 fw-semibold"
          >
            Отменить действие
          </button>

          <div class="d-flex align-items-center justify-content-between gap-2 border border-secondary-subtle rounded-3 bg-body px-2 py-1">
            <div class="d-flex align-items-center gap-1 min-w-0">
              <span class="small text-secondary text-nowrap">Старт партии:</span>
              <input
                type="number"
                min="0"
                max="99"
                x-model.number="presetLeftScore"
                aria-label="Начальный счёт левой команды"
                class="form-control form-control-sm text-center fw-bold text-primary px-1"
                style="width: 48px;"
              />
              <span class="small text-secondary">:</span>
              <input
                type="number"
                min="0"
                max="99"
                x-model.number="presetRightScore"
                aria-label="Начальный счёт правой команды"
                class="form-control form-control-sm text-center fw-bold text-danger px-1"
                style="width: 48px;"
              />
            </div>

            <button
              type="button"
              @click="createAndStartGame()"
              class="btn btn-success btn-sm text-nowrap fw-semibold"
            >
              Завести игру
            </button>
          </div>
        </div>

        <!-- ЭКРАН «СОСТАВЫ»: открывается только при нажатии «Составы» на основном экране -->
        <div
          x-show="step === 'board' && lineupsOpen"
          x-cloak
          class="position-fixed top-0 start-0 w-100 h-100 bg-body d-flex flex-column"
          style="z-index: 1060;"
        >
          <div class="d-flex align-items-center justify-content-between gap-2 p-2 border-bottom border-secondary-subtle bg-body-tertiary flex-shrink-0">
            <button
              type="button"
              @click="closeLineupsView()"
              class="btn btn-outline-secondary btn-sm py-0 px-2"
            >
              ← Назад к игре
            </button>
            <h3 class="h6 fw-semibold mb-0">Составы</h3>
            <span class="small text-secondary" x-text="'Записалось: ' + signedUpPlayers.length"></span>
          </div>

          <div class="flex-grow-1 p-2 d-flex flex-column gap-3" style="overflow-y: auto;">
            <div>
              <div class="small fw-semibold text-secondary mb-1">
                Записались на игру (<span x-text="signedUpPlayers.length"></span>)
              </div>
              <div class="d-flex flex-column gap-1">
                <template x-if="signedUpPlayers.length === 0">
                  <div class="text-secondary small border border-secondary-subtle rounded-3 p-2">
                    На эту игру пока никто не записался
                  </div>
                </template>
                <template x-for="sp in signedUpPlayers" :key="sp.id">
                  <div class="d-flex align-items-center justify-content-between gap-2 border border-secondary-subtle rounded-3 px-2 py-1 bg-body-tertiary">
                    <span class="small fw-medium text-truncate" x-text="sp.name"></span>
                    <select
                      :value="getPlayerTeamId(sp.id)"
                      @change="assignPlayerToTeam(sp.id, $event.target.value)"
                      class="form-select form-select-sm"
                      style="max-width: 180px;"
                    >
                      <option value="">Без команды</option>
                      <template x-for="t in teams" :key="t.id">
                        <option :value="String(t.id)" x-text="t.name"></option>
                      </template>
                    </select>
                  </div>
                </template>
              </div>
            </div>

            <div class="row g-2">
              <template x-for="t in teams" :key="t.id">
                <div class="col-12 col-md-6">
                  <div class="border border-secondary-subtle rounded-3 p-2 h-100 bg-body-tertiary">
                    <div class="small fw-semibold mb-1" x-text="t.name"></div>
                    <div class="d-flex flex-column gap-1">
                      <template x-for="tp in (t.players || [])" :key="tp.id">
                        <div class="d-flex align-items-center justify-content-between small px-2 py-1 rounded bg-body border border-secondary-subtle">
                          <span class="text-truncate" x-text="tp.name"></span>
                          <button
                            type="button"
                            @click="removePlayerFromTeam(t.id, tp.id)"
                            class="btn btn-link btn-sm text-danger p-0 ms-2 text-decoration-none"
                          >
                            ×
                          </button>
                        </div>
                      </template>
                    </div>
                  </div>
                </div>
              </template>
            </div>
          </div>
        </div>
      </section>
    </div>
  `;
}