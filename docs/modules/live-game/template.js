export function renderLiveGameTemplate() {
  return `
    <div x-data="liveGameController()" x-init="init()" class="w-100">
      <!-- ЭКРАН 1: Выбор актуальной игры -->
      <div x-show="step === 'select'" class="container py-3" style="max-width: 720px;">
        <div class="card border-secondary-subtle rounded-4 shadow-sm">
          <div class="card-body p-3">
            <h2 class="h6 fw-semibold mb-3">Выбор игры</h2>

            <div
              x-show="errorMsg"
              x-cloak
              class="alert alert-danger py-2 px-3 small mb-3"
              x-text="errorMsg"
            ></div>

            <div class="d-flex align-items-center gap-2">
              <select
                x-model="selectedGameId"
                class="form-select form-select-sm"
              >
                <option value="">Выберите игру из списка актуальных...</option>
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

      <!-- ЭКРАН 2: Один блок на всю страницу без прокрутки -->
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
              ← Игры
            </button>
            <span class="small fw-medium text-truncate" x-text="currentGameTitle"></span>
          </div>

          <button
            type="button"
            @click="toggleLineupsModal()"
            class="btn btn-primary btn-sm py-0 px-3 flex-shrink-0"
          >
            Составы
          </button>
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
      </section>
    </div>
  `;
}