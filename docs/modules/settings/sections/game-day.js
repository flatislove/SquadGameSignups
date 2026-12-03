function isClosedStatusValue(val) {
  const st = String(val || "").trim().toLowerCase();
  return (
    st === "closed" ||
    st === "finished" ||
    st === "completed" ||
    st === "закрыта" ||
    st === "закрыт"
  );
}

function isClosedGame(g) {
  return Boolean(
    g?.closed ||
      g?.is_closed ||
      isClosedStatusValue(g?.status) ||
      isClosedStatusValue(g?.state)
  );
}

function normalizeNullableId(val) {
  if (val === undefined || val === null) return null;
  const str = String(val).trim();
  return str === "" ? null : str;
}

function normalizeGames(list) {
  if (!Array.isArray(list)) return [];
  return list.map((g, idx) => {
    const id = String(g?.id ?? g?.game_id ?? `game_${idx}`);
    const title = g?.title || g?.name || g?.date || `Игра #${idx + 1}`;
    const meta = [g?.date, g?.time || g?.start_time].filter(Boolean).join(" · ");
    const rawItems = Array.isArray(g?.matches)
      ? g.matches
      : Array.isArray(g?.games)
        ? g.games
        : g
          ? [g]
          : [];

    const subGames = rawItems.map((item, sIdx) => {
      const sTitle = item?.title || item?.name || `Игра #${sIdx + 1}`;
      const timeInfo = [item?.start_time || item?.time, item?.end_time]
        .filter(Boolean)
        .join(" – ");
      const itemClosed = isClosedGame(item);
      const statusText =
        item?.status || (itemClosed ? "Закрыта" : "Активна");

      return {
        ...item,
        id: String(item?.id ?? item?.match_id ?? `${id}_sub_${sIdx}`),
        title: sTitle,
        meta: timeInfo || g?.date || "",
        statusText,
      };
    });

    return {
      ...g,
      _gid: id,
      _title: title,
      _meta: meta,
      _closed: isClosedGame(g),
      _subGames: subGames,
    };
  });
}

export function registerGameDayAlpineData(draft, state) {
  const alpine = window.Alpine;
  if (!alpine || typeof alpine.data !== "function") return;

  const initialDraft = draft?.gameDay && typeof draft.gameDay === "object" ? draft.gameDay : {};
  const normalized = normalizeGames(state?.games);

  alpine.data("settingsGameDaySection", () => ({
    selectedGameDayId: normalizeNullableId(initialDraft.selectedGameDayId),
    confirmCloseId: normalizeNullableId(initialDraft.confirmCloseId),
    games: normalized,

    get selectedDay() {
      if (this.selectedGameDayId === null) return null;
      return this.games.find((g) => g._gid === String(this.selectedGameDayId)) || null;
    },

    get selectedDayTitle() {
      if (!this.selectedDay) return "";
      return (
        this.selectedDay.title ||
        this.selectedDay.name ||
        this.selectedDay.date ||
        `Игровой день #${this.selectedGameDayId}`
      );
    },

    get activeGames() {
      return this.games.filter((g) => !g._closed);
    },

    get closedGames() {
      return this.games.filter((g) => g._closed);
    },

    openGameDay(gid) {
      this.selectedGameDayId = String(gid);
      this.confirmCloseId = null;
      window.dispatchEvent(
        new CustomEvent("settings:action", {
          detail: { action: "open-gameday", gameId: gid },
        })
      );
    },

    backToGameDays() {
      this.selectedGameDayId = null;
      this.confirmCloseId = null;
      window.dispatchEvent(
        new CustomEvent("settings:action", {
          detail: { action: "back-to-gamedays" },
        })
      );
    },

    askCloseGame(gid) {
      this.confirmCloseId = String(gid);
      window.dispatchEvent(
        new CustomEvent("settings:action", {
          detail: { action: "ask-close-game", gameId: gid },
        })
      );
    },

    cancelCloseGame() {
      this.confirmCloseId = null;
      window.dispatchEvent(
        new CustomEvent("settings:action", {
          detail: { action: "cancel-close-game" },
        })
      );
    },

    confirmCloseGame(gid) {
      const targetId = String(gid);
      this.games = this.games.map((g) => {
        if (g._gid !== targetId) return g;
        const nextSubGames = Array.isArray(g._subGames)
          ? g._subGames.map((item) => ({
              ...item,
              status: item?.status || "closed",
              statusText: item?.status ? item.status : "Закрыта",
            }))
          : [];
        return {
          ...g,
          _closed: true,
          closed: true,
          is_closed: true,
          status: "closed",
          _subGames: nextSubGames,
        };
      });
      this.confirmCloseId = null;
      window.dispatchEvent(
        new CustomEvent("settings:action", {
          detail: { action: "confirm-close-game", gameId: gid },
        })
      );
    },
  }));
}

export function renderGameDaySection(draft, state) {
  registerGameDayAlpineData(draft, state);

  return `
    <div class="d-flex flex-column gap-3" x-data="settingsGameDaySection()">
      <template x-if="selectedGameDayId !== null">
        <section class="card bg-body-tertiary border rounded-4">
          <div class="card-header bg-transparent border-bottom d-flex align-items-center justify-content-between gap-2 pt-3 pb-2">
            <div>
              <h3 class="h6 fw-bold mb-0" x-text="selectedDayTitle"></h3>
              <p class="small text-body-secondary mb-0">Игры выбранного игрового дня</p>
            </div>
            <button
              type="button"
              class="btn btn-outline-secondary btn-sm"
              data-settings-action="back-to-gamedays"
              @click="backToGameDays()"
            >
              ← К списку дней
            </button>
          </div>
          <div class="card-body d-flex flex-column gap-2">
            <template x-if="!selectedDay || selectedDay._subGames.length === 0">
              <div class="text-center text-body-secondary py-3 small">
                В этом игровом дне пока нет карточек игр
              </div>
            </template>

            <template x-for="item in (selectedDay ? selectedDay._subGames : [])" :key="item.id">
              <div class="d-flex align-items-center justify-content-between gap-2 p-3 rounded-3 bg-body border">
                <div>
                  <div class="fw-semibold" x-text="item.title"></div>
                  <div class="small text-body-secondary" x-text="item.meta"></div>
                </div>
                <span class="badge text-bg-secondary" x-text="item.statusText"></span>
              </div>
            </template>
          </div>
        </section>
      </template>

      <template x-if="selectedGameDayId === null">
        <div class="d-flex flex-column gap-3">
          <section class="card bg-body-tertiary border rounded-4" x-show="activeGames.length > 0">
            <div class="card-header bg-transparent border-bottom pt-3 pb-2">
              <h3 class="h6 fw-bold mb-0">Активные игры</h3>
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
                    <span class="small text-body-secondary" x-text="g._meta || 'Открыть игры дня'"></span>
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
                    <span class="small text-body-secondary" x-text="g._meta || 'Открыть игры дня'"></span>
                  </button>
                  <span class="badge text-bg-secondary">Закрыта</span>
                </div>
              </template>
            </div>
          </section>
        </div>
      </template>
    </div>
  `;
}