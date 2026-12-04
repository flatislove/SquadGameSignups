export function renderSignupsTemplate() {
  return `
    <div class="container px-0 d-flex flex-column gap-3" x-data="signupsApp()" x-init="init()">
      <div class="d-flex align-items-center justify-content-between gap-2">
        <h3 class="h4 fw-bold mb-0">Запись на игры</h3>
      </div>

      <template x-if="error">
        <div class="alert alert-warning border rounded-4 mb-0" role="alert" x-text="error"></div>
      </template>

      <!-- Блок 1: Баланс игрока -->
      <section class="card bg-body-tertiary border rounded-4" aria-label="Баланс игрока">
        <div class="card-body d-flex align-items-center justify-content-between gap-2 py-3">
          <div>
            <div class="small text-body-secondary">Баланс игрока</div>
            <div class="fs-5 fw-bold mt-1" x-text="balanceText"></div>
          </div>
          <span class="badge text-bg-secondary">Аккаунт</span>
        </div>
      </section>

      <!-- Блок 2: Игры, на которые игрок уже записан -->
      <section class="card bg-body-tertiary border rounded-4" aria-label="Мои записи">
        <div class="card-header bg-transparent border-bottom pt-3 pb-2 d-flex align-items-center justify-content-between">
          <h4 class="h6 fw-bold mb-0">Вы записаны</h4>
          <span class="badge text-bg-success" x-text="signedUpGames.length"></span>
        </div>
        <div class="card-body">
          <template x-if="loading && signedUpGames.length === 0">
            <div class="d-flex align-items-center gap-2 text-body-secondary small py-2">
              <span class="spinner-border spinner-border-sm" role="status" aria-hidden="true"></span>
              <span>Загрузка...</span>
            </div>
          </template>

          <template x-if="!loading && signedUpGames.length === 0">
            <div class="text-body-secondary small py-2">Вы пока не записаны ни на одну игру.</div>
          </template>

          <template x-if="signedUpGames.length > 0">
            <div class="d-flex flex-column gap-2">
              <template
                x-for="(game, idx) in signedUpGames"
                :key="(game.id || game.game_id || 'signed') + '-' + (game.chatId || '') + '-' + idx"
              >
                <div
                  role="button"
                  tabindex="0"
                  class="p-3 rounded-3 bg-body border d-flex align-items-center justify-content-between gap-2"
                  style="cursor: pointer;"
                  @click="openGameSignup(game)"
                  @keydown.enter.prevent="openGameSignup(game)"
                  @keydown.space.prevent="openGameSignup(game)"
                >
                  <div>
                    <div class="fw-semibold" x-text="game.title"></div>
                    <div class="small text-body-secondary">
                      <span x-text="game.dateText"></span>
                      <span x-show="Boolean(game.timeText && game.timeText !== '-')" x-text="' · ' + game.timeText"></span>
                      <span x-show="Boolean(game.venueName)" x-text="' · ' + game.venueName"></span>
                    </div>
                    <div class="small mt-1">
                      <span class="badge text-bg-success me-1">Записан</span>
                      <span class="text-body-secondary" x-text="'Мест: ' + game.spotsText + ' · ' + game.feeText"></span>
                    </div>
                  </div>
                  <span class="text-body-secondary flex-shrink-0" aria-hidden="true">›</span>
                </div>
              </template>
            </div>
          </template>
        </div>
      </section>

      <!-- Блок 3: Актуальные игры, на которые игрок ещё не записан -->
      <section class="card bg-body-tertiary border rounded-4" aria-label="Доступные игры">
        <div class="card-header bg-transparent border-bottom pt-3 pb-2 d-flex align-items-center justify-content-between">
          <h4 class="h6 fw-bold mb-0">Актуальные игры (без записи)</h4>
          <span class="badge text-bg-secondary" x-text="availableGames.length"></span>
        </div>
        <div class="card-body">
          <template x-if="loading && availableGames.length === 0">
            <div class="d-flex align-items-center gap-2 text-body-secondary small py-2">
              <span class="spinner-border spinner-border-sm" role="status" aria-hidden="true"></span>
              <span>Загрузка...</span>
            </div>
          </template>

          <template x-if="!loading && availableGames.length === 0">
            <div class="text-body-secondary small py-2">Сейчас нет открытых игр без записи.</div>
          </template>

          <template x-if="availableGames.length > 0">
            <div class="d-flex flex-column gap-2">
              <template
                x-for="(game, idx) in availableGames"
                :key="(game.id || game.game_id || 'available') + '-' + (game.chatId || '') + '-' + idx"
              >
                <div
                  role="button"
                  tabindex="0"
                  class="p-3 rounded-3 bg-body border d-flex align-items-center justify-content-between gap-2"
                  style="cursor: pointer;"
                  @click="openGameSignup(game)"
                  @keydown.enter.prevent="openGameSignup(game)"
                  @keydown.space.prevent="openGameSignup(game)"
                >
                  <div>
                    <div class="fw-semibold" x-text="game.title"></div>
                    <div class="small text-body-secondary">
                      <span x-text="game.dateText"></span>
                      <span x-show="Boolean(game.timeText && game.timeText !== '-')" x-text="' · ' + game.timeText"></span>
                      <span x-show="Boolean(game.venueName)" x-text="' · ' + game.venueName"></span>
                    </div>
                    <div class="small mt-1 text-body-secondary">
                      <span x-text="'Мест: ' + game.spotsText + ' · ' + game.feeText"></span>
                    </div>
                  </div>
                  <span class="text-body-secondary flex-shrink-0" aria-hidden="true">›</span>
                </div>
              </template>
            </div>
          </template>
        </div>
      </section>
    </div>
  `;
}