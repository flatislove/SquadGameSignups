function parseTelegramId(raw) {
  const clean = String(raw ?? "").trim();
  if (!clean) return null;
  const num = Number(clean);
  return Number.isFinite(num) && num > 0 ? Math.trunc(num) : null;
}

function buildPlayerSubline(username, tgIdStr) {
  return [username ? `@${username}` : "", tgIdStr ? `ID: ${tgIdStr}` : ""]
    .filter(Boolean)
    .join(" · ") || "Без данных";
}

function normalizePlayers(list) {
  if (!Array.isArray(list)) return [];
  return list.map((p, idx) => {
    const title = p?.name || p?.first_name || `Участник #${idx + 1}`;
    const rawUsername = p?.username ? String(p.username).replace(/^@/, "").trim() : "";
    const tgId = p?.telegram_id ?? p?.telegramId ?? p?.id ?? "";
    const tgIdStr = tgId !== "" && tgId !== null && tgId !== undefined ? String(tgId).trim() : "";

    return {
      ...p,
      _index: idx,
      _title: title,
      _username: rawUsername ? `@${rawUsername}` : "",
      _telegramId: tgIdStr,
      _sub: buildPlayerSubline(rawUsername, tgIdStr),
    };
  });
}

function parseInitialEditingIndex(raw) {
  if (raw === undefined || raw === null || raw === "") return null;
  const num = Number(raw);
  return Number.isInteger(num) && num >= 0 ? num : null;
}

export function registerPlayersAlpineData(draft, state) {
  const alpine = window.Alpine;
  if (!alpine || typeof alpine.data !== "function") return;

  const initialDraft = draft?.players && typeof draft.players === "object" ? draft.players : {};
  const normalizedPlayers = normalizePlayers(state?.players);
  const startEditingIndex = parseInitialEditingIndex(initialDraft.editingIndex);
  const startPlayer =
    startEditingIndex !== null && normalizedPlayers[startEditingIndex]
      ? normalizedPlayers[startEditingIndex]
      : null;

  alpine.data("settingsPlayersSection", () => ({
    name: initialDraft.name ?? startPlayer?._title ?? "",
    username: initialDraft.username ?? startPlayer?._username ?? "",
    telegramId: initialDraft.telegramId ?? startPlayer?._telegramId ?? "",
    editingIndex: startPlayer ? startEditingIndex : null,
    players: normalizedPlayers,

    editPlayer(idx) {
      const target = this.players[idx];
      if (!target) return;
      this.editingIndex = idx;
      this.name = target._title || "";
      this.username = target._username || "";
      this.telegramId = target._telegramId || "";
      window.dispatchEvent(
        new CustomEvent("settings:action", {
          detail: { action: "edit-player", playerIndex: idx, player: target },
        })
      );
    },

    resetPlayer() {
      this.editingIndex = null;
      this.name = "";
      this.username = "";
      this.telegramId = "";
      window.dispatchEvent(
        new CustomEvent("settings:action", {
          detail: { action: "reset-player" },
        })
      );
    },

    savePlayer() {
      const cleanName = String(this.name || "").trim();
      if (!cleanName) return;

      const cleanUsername = String(this.username || "").trim().replace(/^@/, "");
      const parsedTgId = parseTelegramId(this.telegramId);
      const cleanTgIdStr = parsedTgId !== null ? String(parsedTgId) : "";

      const payload = {
        name: cleanName,
        username: cleanUsername || null,
        telegram_id: parsedTgId,
      };

      const entry = {
        ...payload,
        _title: cleanName,
        _username: cleanUsername ? `@${cleanUsername}` : "",
        _telegramId: cleanTgIdStr,
        _sub: buildPlayerSubline(cleanUsername, cleanTgIdStr),
      };

      const targetIdx =
        this.editingIndex !== null && this.players[this.editingIndex] ? this.editingIndex : null;

      let nextList;
      if (targetIdx !== null) {
        nextList = this.players.map((item, idx) =>
          idx === targetIdx ? { ...item, ...entry, _index: idx } : { ...item, _index: idx }
        );
      } else {
        nextList = [...this.players, entry].map((item, idx) => ({ ...item, _index: idx }));
      }

      this.players = nextList;
      this.resetPlayer();

      window.dispatchEvent(
        new CustomEvent("settings:action", {
          detail: {
            action: "save-player",
            playerIndex: targetIdx,
            payload,
          },
        })
      );
    },
  }));
}

export function renderPlayersSection(draft, state) {
  registerPlayersAlpineData(draft, state);

  return `
    <div class="d-flex flex-column gap-3" x-data="settingsPlayersSection()">
      <form class="card bg-body-tertiary border rounded-4" @submit.prevent="savePlayer()">
        <div class="card-body d-flex flex-column gap-3">
          <div class="row g-2">
            <div class="col-12 col-sm-5">
              <label class="form-label small text-body-secondary mb-1">Имя</label>
              <input
                type="text"
                class="form-control form-control-sm"
                name="playerName"
                x-model="name"
                placeholder="Имя участника"
              />
            </div>

            <div class="col-12 col-sm-4">
              <label class="form-label small text-body-secondary mb-1">Username</label>
              <input
                type="text"
                class="form-control form-control-sm"
                name="playerUsername"
                x-model="username"
                placeholder="@username"
              />
            </div>

            <div class="col-12 col-sm-3">
              <label class="form-label small text-body-secondary mb-1">Телеграм ID</label>
              <input
                type="text"
                inputmode="numeric"
                class="form-control form-control-sm"
                name="playerTelegramId"
                x-model="telegramId"
                placeholder="123456789"
              />
            </div>
          </div>

          <div class="d-flex flex-wrap justify-content-end gap-2">
            <button
              type="button"
              class="btn btn-outline-secondary btn-sm"
              data-settings-action="reset-player"
              @click="resetPlayer()"
            >
              Очистить
            </button>
            <button
              type="submit"
              class="btn btn-primary btn-sm px-3"
              data-settings-action="save-player"
              x-text="editingIndex !== null ? 'Обновить' : 'Сохранить'"
            >
              Сохранить
            </button>
          </div>
        </div>
      </form>

      <section class="card bg-body-tertiary border rounded-4">
        <div class="card-header bg-transparent border-bottom pt-3 pb-2">
          <h3 class="h6 fw-bold mb-0">Участники</h3>
        </div>
        <div class="card-body">
          <template x-if="players.length === 0">
            <div class="text-center text-body-secondary py-2 small">
              Участники пока не добавлены
            </div>
          </template>

          <div class="list-group list-group-flush" x-show="players.length > 0">
            <template x-for="(p, idx) in players" :key="String(p.id ?? p._telegramId ?? idx)">
              <div class="list-group-item bg-transparent d-flex align-items-center justify-content-between gap-2 px-0">
                <div class="d-flex flex-column">
                  <span class="fw-semibold" x-text="p._title"></span>
                  <span class="small text-body-secondary" x-text="p._sub"></span>
                </div>
                <button
                  type="button"
                  class="btn btn-outline-secondary btn-sm"
                  data-settings-action="edit-player"
                  :data-player-index="idx"
                  @click="editPlayer(idx)"
                >
                  Изменить
                </button>
              </div>
            </template>
          </div>
        </div>
      </section>
    </div>
  `;
}