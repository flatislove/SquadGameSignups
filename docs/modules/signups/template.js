export function renderSignupsTemplate() {
  return `
    <div class="container px-0 d-flex flex-column gap-3" x-data="signupsApp()" x-init="init()">
      <div class="d-flex align-items-center justify-content-between gap-2">
        <h3 class="h4 fw-bold mb-0">Запись на игры</h3>
        <button
          type="button"
          class="btn btn-outline-secondary btn-sm"
          @click="reload()"
          :disabled="loading"
        >
          <span x-show="loading" class="spinner-border spinner-border-sm me-1" role="status" aria-hidden="true"></span>
          <span>Обновить</span>
        </button>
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
        <div class="card-header bg-transparent border-bottom pt-3 pb-2">
          <h4 class="h6 fw-bold mb-0">Вы записаны</h4>
        </div>
        <div class="card-body">
          <template x-if="loading && signedUpGames.length === 0">
            <div class="text-body-secondary small py-2">Загрузка...</div>
          </template>

          <template x-if="!loading && signedUpGames.length === 0">
            <div class="text-body-secondary small py-2">Вы пока не записаны ни на одну игру.</div>
          </template>

          <div class="d-flex flex-column gap-2" x-show="signedUpGames.length > 0">
            <template x-for="game in signedUpGames" :key="game.id">
              <div class="p-3 rounded-3 bg-body border d-flex flex-column flex-sm-row align-items-sm-center justify-content-between gap-2">
                <div>
                  <div class="fw-semibold" x-text="game.title"></div>
                  <div class="small text-body-secondary">
                    <span x-text="game.dateText"></span>
                    <span x-show="game.timeText && game.timeText !== '-'" x-text="' · ' + game.timeText"></span>
                    <span x-show="game.venueName" x-text="' · ' + game.venueName"></span>
                  </div>
                  <div class="small mt-1">
                    <span class="badge text-bg-success me-1">Записан</span>
                    <span class="text-body-secondary" x-text="'Мест: ' + game.spotsText + ' · ' + game.feeText"></span>
                  </div>
                </div>
                <button
                  type="button"
                  class="btn btn-outline-danger btn-sm text-nowrap"
                  :disabled="actionGameId === game.id"
                  @click="cancelSignup(game)"
                >
                  <span x-show="actionGameId === game.id" class="spinner-border spinner-border-sm me-1" role="status" aria-hidden="true"></span>
                  <span>Отменить запись</span>
                </button>
              </div>
            </template>
          </div>
        </div>
      </section>

      <!-- Блок 3: Актуальные игры, на которые игрок ещё не записан -->
      <section class="card bg-body-tertiary border rounded-4" aria-label="Доступные игры">
        <div class="card-header bg-transparent border-bottom pt-3 pb-2">
          <h4 class="h6 fw-bold mb-0">Актуальные игры (без записи)</h4>
        </div>
        <div class="card-body">
          <template x-if="loading && availableGames.length === 0">
            <div class="text-body-secondary small py-2">Загрузка...</div>
          </template>

          <template x-if="!loading && availableGames.length === 0">
            <div class="text-body-secondary small py-2">Сейчас нет открытых игр без записи.</div>
          </template>

          <div class="d-flex flex-column gap-2" x-show="availableGames.length > 0">
            <template x-for="game in availableGames" :key="game.id">
              <div class="p-3 rounded-3 bg-body border d-flex flex-column flex-sm-row align-items-sm-center justify-content-between gap-2">
                <div>
                  <div class="fw-semibold" x-text="game.title"></div>
                  <div class="small text-body-secondary">
                    <span x-text="game.dateText"></span>
                    <span x-show="game.timeText && game.timeText !== '-'" x-text="' · ' + game.timeText"></span>
                    <span x-show="game.venueName" x-text="' · ' + game.venueName"></span>
                  </div>
                  <div class="small mt-1 text-body-secondary">
                    <span x-text="'Мест: ' + game.spotsText + ' · ' + game.feeText"></span>
                  </div>
                </div>
                <button
                  type="button"
                  class="btn btn-primary btn-sm text-nowrap"
                  :disabled="actionGameId === game.id || game.isFull"
                  @click="signupGame(game)"
                >
                  <span x-show="actionGameId === game.id" class="spinner-border spinner-border-sm me-1" role="status" aria-hidden="true"></span>
                  <span x-text="game.isFull ? 'Мест нет' : 'Записаться'"></span>
                </button>
              </div>
            </template>
          </div>
        </div>
      </section>
    </div>
  `;
}