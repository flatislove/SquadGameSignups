export function renderLiveGameTemplate() {
  return `
    <div x-data="liveGameController()" x-init="init()" class="w-full">
      <!-- ЭКРАН 1: Выбор актуальной игры -->
      <div x-show="step === 'select'" class="max-w-xl mx-auto p-4">
        <div class="rounded-2xl border border-slate-700/70 bg-slate-900/90 p-4 shadow-lg">
          <h2 class="text-lg font-semibold text-white mb-3">Выбор игры</h2>

          <div x-show="errorMsg" class="mb-3 rounded-xl border border-red-500/50 bg-red-950/60 px-3 py-2 text-sm text-red-200" x-text="errorMsg"></div>

          <div class="flex items-center gap-2">
            <select
              x-model="selectedGameId"
              class="flex-1 rounded-xl border border-slate-700 bg-slate-800 px-3 py-2.5 text-sm text-white focus:border-blue-500 focus:outline-none"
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
              class="shrink-0 rounded-xl bg-blue-600 px-4 py-2.5 text-sm font-medium text-white hover:bg-blue-500 disabled:opacity-40"
            >
              Применить
            </button>
          </div>
        </div>
      </div>

      <!-- ЭКРАН 2: Полноэкранный блок ведения игры без прокрутки -->
      <section
        x-show="step === 'board'"
        x-cloak
        class="fixed inset-0 z-40 flex flex-col h-dvh w-screen overflow-hidden select-none bg-slate-950 text-slate-100"
      >
        <!-- ВЕРХНИЙ ОБЩИЙ БЛОК ДЛЯ АДМИНА (только владелец и админ) -->
        <header
          x-show="isAdminOrOwner"
          class="shrink-0 flex items-center justify-between gap-2 px-3 py-1.5 border-b border-slate-800 bg-slate-900/95"
        >
          <div class="flex items-center gap-2 min-w-0">
            <button
              type="button"
              @click="backToSelector()"
              class="rounded-lg border border-slate-700 bg-slate-800 px-2.5 py-1 text-xs text-slate-200 hover:bg-slate-700"
            >
              ← Игры
            </button>
            <span class="truncate text-xs font-medium text-slate-300" x-text="currentGameTitle"></span>
          </div>

          <div class="flex items-center gap-2 shrink-0">
            <button
              type="button"
              @click="toggleLineupsModal()"
              class="rounded-lg bg-indigo-600 px-3 py-1 text-xs font-semibold text-white hover:bg-indigo-500"
            >
              Составы
            </button>
          </div>
        </header>

        <!-- ОСНОВНОЕ ПОЛЕ: 2 ЧАСТИ (ЛЕВАЯ И ПРАВАЯ КОМАНДЫ) -->
        <div class="flex-1 min-h-0 grid grid-cols-2 divide-x divide-slate-800 overflow-hidden">
          <!-- ЛЕВАЯ КОМАНДА -->
          <div class="flex flex-col min-h-0 overflow-hidden bg-slate-950">
            <div class="shrink-0 p-2 border-b border-slate-800/80 bg-slate-900/50 space-y-1.5">
              <select
                x-model="leftTeamId"
                @change="onTeamChange('left', leftTeamId)"
                class="w-full rounded-lg border border-slate-700 bg-slate-800 px-2 py-1 text-xs font-medium text-white focus:border-blue-500 focus:outline-none"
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
                class="w-full rounded-lg border border-amber-500/40 bg-amber-500/15 py-1 text-xs font-medium text-amber-200 hover:bg-amber-500/25 disabled:opacity-35"
              >
                Замена
              </button>
            </div>

            <!-- Счёт партии свайпами влево/вправо -->
            <div
              @pointerdown="startSwipe($event, 'left')"
              @pointerup="endSwipe($event, 'left')"
              title="Свайп влево/вправо для изменения счёта"
              class="shrink-0 py-2 px-2 text-center border-b border-slate-800/80 bg-blue-950/25 touch-none cursor-ew-resize"
            >
              <div class="text-[10px] uppercase tracking-wider text-slate-400">Счёт партии (свайп)</div>
              <div class="text-3xl font-extrabold leading-tight text-blue-400" x-text="leftScore"></div>
            </div>

            <!-- Список игроков левой команды в столбик (кликабельные) -->
            <div class="flex-1 min-h-0 overflow-y-auto p-1.5 space-y-1">
              <template x-for="p in leftPlayers" :key="p.id">
                <button
                  type="button"
                  @click="onPlayerClick('left', p)"
                  :class="selectedLeftPlayerId === String(p.id)
                    ? 'border-blue-400 bg-blue-600/25 text-white'
                    : 'border-slate-800 bg-slate-900/70 text-slate-200 hover:bg-slate-800/80'"
                  class="w-full flex items-center justify-between rounded-lg border px-2.5 py-1.5 text-left text-xs transition"
                >
                  <span class="truncate font-medium" x-text="p.name"></span>
                  <span class="ml-1 shrink-0 text-[10px] text-slate-400" x-show="(p.actionsCount || 0) > 0" x-text="p.actionsCount"></span>
                </button>
              </template>
            </div>
          </div>

          <!-- ПРАВАЯ КОМАНДА -->
          <div class="flex flex-col min-h-0 overflow-hidden bg-slate-950">
            <div class="shrink-0 p-2 border-b border-slate-800/80 bg-slate-900/50 space-y-1.5">
              <select
                x-model="rightTeamId"
                @change="onTeamChange('right', rightTeamId)"
                class="w-full rounded-lg border border-slate-700 bg-slate-800 px-2 py-1 text-xs font-medium text-white focus:border-rose-500 focus:outline-none"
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
                class="w-full rounded-lg border border-amber-500/40 bg-amber-500/15 py-1 text-xs font-medium text-amber-200 hover:bg-amber-500/25 disabled:opacity-35"
              >
                Замена
              </button>
            </div>

            <!-- Счёт партии свайпами влево/вправо -->
            <div
              @pointerdown="startSwipe($event, 'right')"
              @pointerup="endSwipe($event, 'right')"
              title="Свайп влево/вправо для изменения счёта"
              class="shrink-0 py-2 px-2 text-center border-b border-slate-800/80 bg-rose-950/25 touch-none cursor-ew-resize"
            >
              <div class="text-[10px] uppercase tracking-wider text-slate-400">Счёт партии (свайп)</div>
              <div class="text-3xl font-extrabold leading-tight text-rose-400" x-text="rightScore"></div>
            </div>

            <!-- Список игроков правой команды в столбик (кликабельные) -->
            <div class="flex-1 min-h-0 overflow-y-auto p-1.5 space-y-1">
              <template x-for="p in rightPlayers" :key="p.id">
                <button
                  type="button"
                  @click="onPlayerClick('right', p)"
                  :class="selectedRightPlayerId === String(p.id)
                    ? 'border-rose-400 bg-rose-600/25 text-white'
                    : 'border-slate-800 bg-slate-900/70 text-slate-200 hover:bg-slate-800/80'"
                  class="w-full flex items-center justify-between rounded-lg border px-2.5 py-1.5 text-left text-xs transition"
                >
                  <span class="truncate font-medium" x-text="p.name"></span>
                  <span class="ml-1 shrink-0 text-[10px] text-slate-400" x-show="(p.actionsCount || 0) > 0" x-text="p.actionsCount"></span>
                </button>
              </template>
            </div>
          </div>
        </div>

        <!-- НИЖНЯЯ ЗОНА: ЛОГИ + ОТМЕНИТЬ ДЕЙСТВИЕ + ЗАВЕДЕНИЕ ИГРЫ С ПРЕДВАРИТЕЛЬНЫМ СЧЁТОМ -->
        <div class="shrink-0 border-t border-slate-800 bg-slate-900/95 p-2 space-y-2">
          <!-- Блок логов -->
          <div class="h-16 overflow-y-auto rounded-lg border border-slate-800 bg-slate-950/90 px-2.5 py-1.5 text-[11px] space-y-0.5">
            <template x-if="logs.length === 0">
              <div class="text-slate-500">Лог активностей и счёта пуст</div>
            </template>
            <template x-for="entry in logs" :key="entry.id">
              <div class="flex items-center justify-between gap-2 text-slate-300">
                <span class="truncate" x-text="entry.text"></span>
                <span class="shrink-0 text-[10px] text-slate-500" x-text="entry.time"></span>
              </div>
            </template>
          </div>

          <!-- Кнопка Отменить действие -->
          <button
            type="button"
            @click="undoLastAction()"
            :disabled="historyStack.length === 0"
            class="w-full rounded-lg border border-slate-700 bg-slate-800 py-1.5 text-xs font-semibold text-slate-100 hover:bg-slate-700 disabled:opacity-35"
          >
            Отменить действие
          </button>

          <!-- Блок заведения игры с предварительным вводом счёта партии -->
          <div class="flex items-center justify-between gap-2 rounded-xl border border-slate-800 bg-slate-950/80 px-2.5 py-1.5">
            <div class="flex items-center gap-1.5 min-w-0">
              <span class="text-[11px] text-slate-400 shrink-0">Старт партии:</span>
              <input
                type="number"
                min="0"
                max="99"
                x-model.number="presetLeftScore"
                aria-label="Начальный счёт левой команды"
                class="w-12 rounded-md border border-slate-700 bg-slate-800 px-1.5 py-1 text-center text-xs font-bold text-blue-300 focus:border-blue-500 focus:outline-none"
              />
              <span class="text-xs text-slate-500">:</span>
              <input
                type="number"
                min="0"
                max="99"
                x-model.number="presetRightScore"
                aria-label="Начальный счёт правой команды"
                class="w-12 rounded-md border border-slate-700 bg-slate-800 px-1.5 py-1 text-center text-xs font-bold text-rose-300 focus:border-rose-500 focus:outline-none"
              />
            </div>

            <button
              type="button"
              @click="createAndStartGame()"
              class="shrink-0 rounded-lg bg-emerald-600 px-3 py-1.5 text-xs font-semibold text-white hover:bg-emerald-500"
            >
              Завести игру
            </button>
          </div>
        </div>
      </section>
    </div>
  `;
}