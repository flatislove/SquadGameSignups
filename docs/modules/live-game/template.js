export function renderLiveGameTemplate() {
  return `
    <div x-data="liveGameController()" x-init="init()" class="w-100">
      <!-- ЭКРАН 1: Выбор актуальной игры группы перед переходом -->
      <div x-show="step === 'select'" class="container py-3" style="max-width: 720px;">
        <div class="card border-secondary-subtle rounded-4 shadow-sm">
          <div class="card-body p-3">
            <h2 class="h6 fw-semibold mb-2">Актуальные игры группы</h2>

            <div
              x-show="errorMsg"
              x-cloak
              class="alert alert-danger py-2 px-3 small mb-2"
              x-text="errorMsg"
            ></div>

            <div class="d-flex align-items-center gap-2">
              <select
                x-model="selectedGameId"
                :disabled="loading || activeGames.length === 0"
                class="form-select form-select-sm"
              >
                <option value="">Выберите игру...</option>
                <template x-for="g in activeGames" :key="g.id">
                  <option :value="String(g.id)" x-text="formatGameOption(g)"></option>
                </template>
              </select>

              <button
                type="button"
                @click="applyGameSelection()"
                :disabled="!selectedGameId || loading"
                class="btn btn-primary btn-sm text-nowrap px-3"
              >
                Применить
              </button>
            </div>
          </div>
        </div>
      </div>

      <!-- ЭКРАН 2: Главный блок подсчёта статистики игры без прокрутки -->
      <section
        x-show="step === 'board'"
        x-cloak
        class="position-fixed top-0 start-0 w-100 bg-body text-body d-flex flex-column user-select-none"
        style="height: 100dvh; overflow: hidden; z-index: 1040;"
      >
        <!-- ВЕРХНИЙ ОБЩИЙ БЛОК ДЛЯ АДМИНА (только владелец и админ) -->
        <header
          x-show="isAdminOrOwner"
          class="d-flex align-items-center justify-content-between gap-2 px-2 py-1 border-bottom border-secondary-subtle bg-body-tertiary flex-shrink-0"
        >
          <div class="d-flex align-items-center gap-2 min-w-0">
            <button
              type="button"
              @click="backToSelector()"
              class="btn btn-outline-secondary btn-sm py-0 px-2"
            >
              ← Назад
            </button>
            <span class="small fw-medium text-truncate" x-text="currentGameTitle"></span>
          </div>

          <div class="d-flex align-items-center gap-1 flex-shrink-0">
            <button
              type="button"
              @click="openLineupsView()"
              class="btn btn-primary btn-sm py-0 px-2"
            >
              Составы
            </button>
            <button
              type="button"
              @click="finishGame()"
              :disabled="gameFinished"
              class="btn btn-outline-danger btn-sm py-0 px-2"
            >
              <span x-text="gameFinished ? 'Завершена' : 'Завершить игру'"></span>
            </button>
          </div>
        </header>

        <!-- ОСНОВНОЕ ПОЛЕ: 2 ЧАСТИ (ЛЕВАЯ И ПРАВАЯ КОМАНДЫ) -->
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

            <!-- Счёт партии свайпами влево/вправо -->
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

            <!-- Список игроков левой команды в столбик (кликабельные) -->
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
                    x-show="(p.actionsCount || 0) > 0"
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

            <!-- Счёт партии свайпами влево/вправо -->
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

            <!-- Список игроков правой команды в столбик (кликабельные) -->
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
                    x-show="(p.actionsCount || 0) > 0"
                    x-text="p.actionsCount"
                  ></span>
                </button>
              </template>
            </div>
          </div>
        </div>

        <!-- НИЖНЯЯ ЗОНА: ЛОГИ + ОТМЕНИТЬ ДЕЙСТВИЕ + ЗАВЕДЕНИЕ ИГРЫ С ПРЕДВАРИТЕЛЬНЫМ СЧЁТОМ -->
        <div class="border-top border-secondary-subtle bg-body-tertiary p-2 d-flex flex-column gap-2 flex-shrink-0">
          <!-- Блок логов -->
          <div
            class="border border-secondary-subtle rounded-3 bg-body px-2 py-1 small"
            style="height: 64px; overflow-y: auto;"
          >
            <template x-if="logs.length === 0">
              <div class="text-secondary small">Лог активностей и счёта пуст</div>
            </template>
            <template x-for="entry in logs" :key="entry.id">
              <div class="d-flex align-items-center justify-content-between gap-2 small">
                <span class="text-truncate" x-text="entry.text"></span>
                <span class="text-secondary flex-shrink-0" style="font-size: 0.7rem;" x-text="entry.time"></span>
              </div>
            </template>
          </div>

          <!-- Кнопка Отменить действие -->
          <button
            type="button"
            @click="undoLastAction()"
            :disabled="historyStack.length === 0"
            class="btn btn-secondary btn-sm w-100 fw-semibold"
          >
            Отменить действие
          </button>

          <!-- Блок заведения игры с предварительным вводом счёта партии -->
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

        <!-- ЭКРАН / ОКНО «СОСТАВЫ»: Записавшиеся на игру, добавление команд и распределение -->
        <div
          x-show="lineupsOpen"
          x-cloak
          class="position-fixed top-0 start-0 w-100 h-100 bg-body d-flex flex-column"
          style="z-index: 1060;"
        >
          <div class="d-flex align-items-center justify-content-between gap-2 p-2 border-bottom border-secondary-subtle bg-body-tertiary flex-shrink-0">
            <h3 class="h6 fw-semibold mb-0">Составы</h3>
            <button
              type="button"
              @click="closeLineupsView()"
              class="btn btn-outline-secondary btn-sm py-0 px-2"
            >
              Закрыть
            </button>
          </div>

          <div class="flex-grow-1 p-2 d-flex flex-column gap-3" style="overflow-y: auto;">
            <!-- Добавление новой команды -->
            <div class="d-flex align-items-center gap-2">
              <input
                type="text"
                x-model="newTeamName"
                @keydown.enter.prevent="addTeam()"
                placeholder="Название новой команды..."
                class="form-control form-control-sm"
              />
              <button
                type="button"
                @click="addTeam()"
                :disabled="!newTeamName.trim()"
                class="btn btn-success btn-sm text-nowrap"
              >
                Добавить команду
              </button>
            </div>

            <!-- Список записавшихся на игру с распределением по командам -->
            <div>
              <div class="small fw-semibold text-secondary mb-1">
                Записались на игру (<span x-text="signedUpPlayers.length"></span>)
              </div>
              <div class="d-flex flex-column gap-1">
                <template x-if="signedUpPlayers.length === 0">
                  <div class="text-secondary small border border-secondary-subtle rounded-3 p-2">
                    Список записавшихся пуст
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

            <!-- Текущие команды и их игроки -->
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