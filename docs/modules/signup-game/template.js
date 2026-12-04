export function renderSignupGameTemplate() {
  return `
    <div class="container px-0 d-flex flex-column gap-3" x-data="signupGameApp()" x-init="init()">
      <div class="d-flex align-items-center justify-content-between gap-2">
        <h3 class="h4 fw-bold mb-0" x-text="game ? game.title : 'Запись на игру'"></h3>
        <button
          type="button"
          class="btn btn-outline-secondary btn-sm text-nowrap"
          @click="goBackToSignups()"
        >
          ← Назад
        </button>
      </div>

      <template x-if="error">
        <div class="alert alert-danger border rounded-4 mb-0" role="alert" x-text="error"></div>
      </template>

      <template x-if="infoMessage">
        <div class="alert alert-success border rounded-4 mb-0" role="status" x-text="infoMessage"></div>
      </template>

      <template x-if="loading && !game">
        <div class="card bg-body-tertiary border rounded-4">
          <div class="card-body d-flex align-items-center gap-2 text-body-secondary">
            <span class="spinner-border spinner-border-sm" role="status" aria-hidden="true"></span>
            <span>Загрузка данных игры...</span>
          </div>
        </div>
      </template>

      <!-- Карточка игры и действие записи -->
      <template x-if="game">
        <section class="card bg-body-tertiary border rounded-4" aria-label="Информация об игре">
          <div class="card-body d-flex flex-column gap-3 py-3">
            <div class="d-flex flex-wrap align-items-center justify-content-between gap-2">
              <div>
                <div class="fw-bold fs-5" x-text="game.title"></div>
                <div class="small text-body-secondary mt-1">
                  <span x-text="game.dateText"></span>
                  <span x-show="game.timeText && game.timeText !== '-'" x-text="' · ' + game.timeText"></span>
                  <span x-show="game.venueName" x-text="' · ' + game.venueName"></span>
                </div>
              </div>
              <div class="d-flex align-items-center gap-2">
                <span class="badge text-bg-success" x-show="game.isSignedUp">Вы записаны</span>
                <span class="badge text-bg-secondary" x-show="game.statusText" x-text="game.statusText"></span>
              </div>
            </div>

            <div class="d-flex flex-wrap align-items-center justify-content-between gap-2 pt-2 border-top small">
              <div class="text-body-secondary">
                <span>Мест: </span>
                <strong class="text-body" x-text="game.spotsText"></strong>
                <span> · Взнос: </span>
                <strong class="text-body" x-text="game.feeText"></strong>
              </div>
              <div class="text-body-secondary">
                <span>Баланс: </span>
                <strong class="text-body" x-text="balanceText"></strong>
              </div>
            </div>

            <template x-if="game.notes">
              <div class="small text-body-secondary bg-body border rounded-3 p-2" x-text="game.notes"></div>
            </template>

            <div class="d-flex flex-wrap gap-2 pt-1">
              <template x-if="!game.isSignedUp">
                <button
                  type="button"
                  class="btn btn-primary"
                  :disabled="submitting || !game.canSignup"
                  @click="signup()"
                >
                  <span x-show="submitting" class="spinner-border spinner-border-sm me-1" role="status" aria-hidden="true"></span>
                  <span x-text="game.isFull ? 'Мест нет' : (game.canSignup ? 'Записаться на игру' : 'Запись закрыта')"></span>
                </button>
              </template>

              <template x-if="game.isSignedUp">
                <button
                  type="button"
                  class="btn btn-outline-danger"
                  :disabled="submitting"
                  @click="cancelSignup()"
                >
                  <span x-show="submitting" class="spinner-border spinner-border-sm me-1" role="status" aria-hidden="true"></span>
                  <span>Отменить запись</span>
                </button>
              </template>
            </div>
          </div>
        </section>
      </template>

      <!-- Список записавшихся игроков -->
      <template x-if="game">
        <section class="card bg-body-tertiary border rounded-4" aria-label="Список записавшихся">
          <div class="card-header bg-transparent border-bottom pt-3 pb-2 d-flex align-items-center justify-content-between">
            <h4 class="h6 fw-bold mb-0">Записавшиеся игроки</h4>
            <span class="badge text-bg-secondary" x-text="game.participants.length"></span>
          </div>
          <div class="card-body">
            <template x-if="game.participants.length === 0">
              <div class="text-body-secondary small py-2">Пока никто не записался.</div>
            </template>

            <div class="d-flex flex-column gap-2" x-show="game.participants.length > 0">
              <template x-for="(p, idx) in game.participants" :key="p.id">
                <div class="p-2 px-3 rounded-3 bg-body border d-flex align-items-center justify-content-between gap-2">
                  <div class="d-flex align-items-center gap-2 min-w-0">
                    <span class="text-body-secondary small" x-text="(idx + 1) + '.'"></span>
                    <span class="fw-semibold text-truncate" x-text="p.name"></span>
                    <span class="small text-body-secondary text-truncate" x-show="p.username" x-text="p.username"></span>
                  </div>
                  <span class="badge text-bg-success flex-shrink-0" x-show="p.isPaid">Оплачено</span>
                </div>
              </template>
            </div>
          </div>
        </section>
      </template>
    </div>
  `;
}