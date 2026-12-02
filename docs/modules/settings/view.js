import { store } from "../../app/store.js";
import { escapeHtml } from "../../shared/ui/layout.js";
import {
  SETTINGS_TABS,
  getActiveSettingsTab,
  setActiveSettingsTab,
  createInitialSettingsDraft,
  bindSettingsEvents,
} from "./settings.js";

const SETTINGS_STYLE_ID = "settings-module-style";

function ensureSettingsStylesheet() {
  if (document.getElementById(SETTINGS_STYLE_ID)) return;
  const link = document.createElement("link");
  link.id = SETTINGS_STYLE_ID;
  link.rel = "stylesheet";
  link.href = new URL("./settings.css", import.meta.url).toString();
  document.head.appendChild(link);
}

function renderTabsBar(activeTab) {
  const buttonsHtml = SETTINGS_TABS.map((tab) => {
    const isActive = tab.id === activeTab;
    return `
      <button
        type="button"
        role="tab"
        class="settings-tab ${isActive ? "is-active" : ""}"
        aria-selected="${isActive ? "true" : "false"}"
        data-settings-tab="${escapeHtml(tab.id)}"
      >
        ${escapeHtml(tab.label)}
      </button>
    `;
  }).join("");

  return `
    <div class="settings-tabs" role="tablist" aria-label="Разделы настроек">
      ${buttonsHtml}
    </div>
  `;
}

function renderAnnouncementsTab(draft, state) {
  const d = draft.announcements;
  const announcements = Array.isArray(state.announcements) ? state.announcements : [];

  const listHtml = announcements.length
    ? announcements
        .map(
          (item, idx) => `
          <div class="settings-list-item">
            <div class="settings-list-item__meta">
              <span class="settings-list-item__title">${escapeHtml(item.title || `Анонс #${idx + 1}`)}</span>
              <span class="settings-list-item__sub">${escapeHtml(item.date || "")} ${escapeHtml(item.time || "")} · мест: ${escapeHtml(item.spotsLimit ?? 18)}</span>
            </div>
            <span class="settings-badge">${item.reminderEnabled === false ? "Без напом." : `Напом. ${escapeHtml(item.reminderMinutesBefore ?? 120)} мин`}</span>
          </div>
        `
        )
        .join("")
    : `<div class="settings-empty">Пока нет сохранённых анонсов для текущей группы</div>`;

  return `
    <section class="settings-card">
      <div class="settings-card__header">
        <div>
          <h2 class="settings-card__title">Анонсы и напоминания</h2>
          <p class="settings-card__desc">Создание анонсов на игру, редактирование текста и параметров, настройка напоминаний</p>
        </div>
        <span class="settings-badge">1 / 7</span>
      </div>

      <div class="settings-grid">
        <label class="settings-field">
          <span class="settings-field__label">Заголовок анонса</span>
          <input type="text" class="settings-input" name="annTitle" value="${escapeHtml(d.title)}" placeholder="Например: Четверг · 4+2" />
        </label>
        <label class="settings-field">
          <span class="settings-field__label">Дата игры</span>
          <input type="date" class="settings-input" name="annDate" value="${escapeHtml(d.date)}" />
        </label>
        <label class="settings-field">
          <span class="settings-field__label">Время начала</span>
          <input type="time" class="settings-input" name="annTime" value="${escapeHtml(d.time)}" />
        </label>
        <label class="settings-field">
          <span class="settings-field__label">Лимит мест</span>
          <input type="number" min="2" max="60" class="settings-input" name="annSpotsLimit" value="${escapeHtml(d.spotsLimit)}" />
        </label>
        <label class="settings-field">
          <span class="settings-field__label">Напоминание за (минут)</span>
          <input type="number" min="5" max="1440" class="settings-input" name="annReminderMinutes" value="${escapeHtml(d.reminderMinutesBefore)}" />
        </label>
      </div>

      <label class="settings-toggle">
        <span class="settings-toggle__text">
          <span class="settings-toggle__title">Отправлять напоминания перед игрой</span>
          <span class="settings-toggle__hint">Автоматическое напоминание участникам до начала игрового дня</span>
        </span>
        <input type="checkbox" class="settings-toggle__checkbox" name="annReminderEnabled" ${d.reminderEnabled ? "checked" : ""} />
      </label>

      <label class="settings-field">
        <span class="settings-field__label">Текст анонса</span>
        <textarea class="settings-textarea" name="annText" placeholder="Подробности записи, зал, правила и примечания...">${escapeHtml(d.text)}</textarea>
      </label>

      <div class="settings-actions">
        <button type="button" class="settings-btn" data-action="reset-announcement">Очистить</button>
        <button type="button" class="settings-btn settings-btn--primary" data-action="save-announcement">Сохранить анонс</button>
      </div>
    </section>

    <section class="settings-card">
      <h3 class="settings-card__title">Список анонсов</h3>
      <div class="settings-list">${listHtml}</div>
    </section>
  `;
}

function renderGameDayTab(draft, state) {
  const d = draft.gameDay;
  const games = Array.isArray(state.games) ? state.games : [];

  const gamesHtml = games.length
    ? games
        .map((g, idx) => {
          const gid = String(g.id ?? g.game_id ?? idx + 1);
          const title = g.title || g.name || g.date || `Игра #${gid.slice(0, 6)}`;
          return `
            <div class="settings-list-item">
              <div class="settings-list-item__meta">
                <span class="settings-list-item__title">${escapeHtml(title)}</span>
                <span class="settings-list-item__sub">ID: ${escapeHtml(gid)}</span>
              </div>
              <span class="settings-badge">${escapeHtml(g.status || "активна")}</span>
            </div>
          `;
        })
        .join("")
    : `<div class="settings-empty">Игровые дни и встречи не загружены</div>`;

  return `
    <section class="settings-card">
      <div class="settings-card__header">
        <div>
          <h2 class="settings-card__title">Игровой день и игры</h2>
          <p class="settings-card__desc">Редактирование игровых дней и игр в них, а также закрытие игрового дня</p>
        </div>
        <span class="settings-badge">2 / 7</span>
      </div>

      <div class="settings-grid">
        <label class="settings-field">
          <span class="settings-field__label">Игровой день / игра</span>
          <input type="text" class="settings-input" name="gameDayId" value="${escapeHtml(d.gameId)}" placeholder="ID или дата игрового дня" />
        </label>
        <label class="settings-field">
          <span class="settings-field__label">Дата дня</span>
          <input type="date" class="settings-input" name="gameDayDate" value="${escapeHtml(d.date)}" />
        </label>
        <label class="settings-field">
          <span class="settings-field__label">Статус дня</span>
          <select class="settings-select" name="gameDayStatus">
            <option value="open" ${d.status === "open" ? "selected" : ""}>Открыт</option>
            <option value="in_progress" ${d.status === "in_progress" ? "selected" : ""}>В процессе</option>
            <option value="closed" ${d.status === "closed" ? "selected" : ""}>Закрыт</option>
          </select>
        </label>
      </div>

      <label class="settings-toggle">
        <span class="settings-toggle__text">
          <span class="settings-toggle__title">Подтвердить закрытие игрового дня</span>
          <span class="settings-toggle__hint">Зафиксировать результаты встреч и завершить активный игровой день</span>
        </span>
        <input type="checkbox" class="settings-toggle__checkbox" name="gameDayCloseConfirm" ${d.closeConfirmed ? "checked" : ""} />
      </label>

      <div class="settings-actions">
        <button type="button" class="settings-btn" data-action="save-gameday">Сохранить изменения</button>
        <button type="button" class="settings-btn settings-btn--primary" data-action="close-gameday">Закрыть игровой день</button>
      </div>
    </section>

    <section class="settings-card">
      <h3 class="settings-card__title">Игры и дни сообщества</h3>
      <div class="settings-list">${gamesHtml}</div>
    </section>
  `;
}

function renderScoreboardTab(draft) {
  const d = draft.scoreboard;
  return `
    <section class="settings-card">
      <div class="settings-card__header">
        <div>
          <h2 class="settings-card__title">Подключение и настройка табло</h2>
          <p class="settings-card__desc">Привязка табло к группе, площадке или игре и параметры вывода</p>
        </div>
        <span class="settings-badge">3 / 7</span>
      </div>

      <div class="settings-grid">
        <label class="settings-field">
          <span class="settings-field__label">ID группы / чата</span>
          <input type="text" class="settings-input" name="sbChatId" value="${escapeHtml(d.chatId)}" placeholder="-100..." />
        </label>
        <label class="settings-field">
          <span class="settings-field__label">Площадка</span>
          <input type="text" class="settings-input" name="sbVenueId" value="${escapeHtml(d.venueId)}" placeholder="ID или название площадки" />
        </label>
        <label class="settings-field">
          <span class="settings-field__label">Активная игра</span>
          <input type="text" class="settings-input" name="sbGameId" value="${escapeHtml(d.gameId)}" placeholder="ID игры для табло" />
        </label>
      </div>

      <label class="settings-toggle">
        <span class="settings-toggle__text">
          <span class="settings-toggle__title">Показывать счёт по сетам</span>
          <span class="settings-toggle__hint">Отображать партии и текущий счёт матча на табло</span>
        </span>
        <input type="checkbox" class="settings-toggle__checkbox" name="sbShowSets" ${d.showSets ? "checked" : ""} />
      </label>

      <label class="settings-toggle">
        <span class="settings-toggle__text">
          <span class="settings-toggle__title">Показывать составы команд</span>
          <span class="settings-toggle__hint">Выводить списки игроков на экране табло</span>
        </span>
        <input type="checkbox" class="settings-toggle__checkbox" name="sbShowRoster" ${d.showRoster ? "checked" : ""} />
      </label>

      <div class="settings-actions">
        <button type="button" class="settings-btn" data-action="test-scoreboard">Проверить связь</button>
        <button type="button" class="settings-btn settings-btn--primary" data-action="save-scoreboard">Подключить / сохранить</button>
      </div>
    </section>
  `;
}

function renderGroupConfigTab(draft) {
  const d = draft.groupConfig;
  return `
    <section class="settings-card">
      <div class="settings-card__header">
        <div>
          <h2 class="settings-card__title">Настройки группы</h2>
          <p class="settings-card__desc">Конфиг группы: отображение имени, публикация live-картинок и базовые поля создания анонса</p>
        </div>
        <span class="settings-badge">4 / 7</span>
      </div>

      <div class="settings-grid">
        <label class="settings-field">
          <span class="settings-field__label">Какое имя игрока отображать</span>
          <select class="settings-select" name="cfgNameMode">
            <option value="first_last" ${d.nameDisplayMode === "first_last" ? "selected" : ""}>Имя и Фамилия</option>
            <option value="first_name" ${d.nameDisplayMode === "first_name" ? "selected" : ""}>Только Имя</option>
            <option value="username" ${d.nameDisplayMode === "username" ? "selected" : ""}>@username / ник</option>
          </select>
        </label>
        <label class="settings-field">
          <span class="settings-field__label">Базовый лимит мест в анонсе</span>
          <input type="number" min="2" max="60" class="settings-input" name="cfgDefaultSpots" value="${escapeHtml(d.defaultSpotsLimit)}" />
        </label>
        <label class="settings-field">
          <span class="settings-field__label">Базовый формат игры</span>
          <input type="text" class="settings-input" name="cfgDefaultFormat" value="${escapeHtml(d.defaultFormat)}" placeholder="Например: 4+2" />
        </label>
        <label class="settings-field">
          <span class="settings-field__label">Базовое время старта</span>
          <input type="time" class="settings-input" name="cfgDefaultTime" value="${escapeHtml(d.defaultStartTime)}" />
        </label>
      </div>

      <label class="settings-toggle">
        <span class="settings-toggle__text">
          <span class="settings-toggle__title">Публиковать в группу в лайве картинки</span>
          <span class="settings-toggle__hint">Автоматически отправлять карточки/сводки по ходу игры в чат группы</span>
        </span>
        <input type="checkbox" class="settings-toggle__checkbox" name="cfgLiveImages" ${d.publishLiveImages ? "checked" : ""} />
      </label>

      <div class="settings-actions">
        <button type="button" class="settings-btn settings-btn--primary" data-action="save-group-config">Сохранить конфиг</button>
      </div>
    </section>
  `;
}

function renderPlayersTab(draft, state) {
  const d = draft.players;
  const players = Array.isArray(state.players) ? state.players : [];
  const query = (d.search || "").trim().toLowerCase();

  const filtered = query
    ? players.filter((p) => {
        const hay = `${p.name || ""} ${p.first_name || ""} ${p.last_name || ""} ${p.username || ""}`.toLowerCase();
        return hay.includes(query);
      })
    : players;

  const listHtml = filtered.length
    ? filtered
        .map((p, idx) => {
          const title = p.name || [p.first_name, p.last_name].filter(Boolean).join(" ") || `Игрок #${idx + 1}`;
          return `
            <div class="settings-list-item">
              <div class="settings-list-item__meta">
                <span class="settings-list-item__title">${escapeHtml(title)}</span>
                <span class="settings-list-item__sub">${escapeHtml(p.username ? `@${p.username}` : "без @username")}</span>
              </div>
              <span class="settings-badge">${escapeHtml(p.role || "участник")}</span>
            </div>
          `;
        })
        .join("")
    : `<div class="settings-empty">Список участников пуст или ничего не найдено</div>`;

  return `
    <section class="settings-card">
      <div class="settings-card__header">
        <div>
          <h2 class="settings-card__title">Участники группы</h2>
          <p class="settings-card__desc">Добавление участников и редактирование данных</p>
        </div>
        <span class="settings-badge">5 / 7</span>
      </div>

      <div class="settings-grid">
        <label class="settings-field">
          <span class="settings-field__label">Имя / ФИО участника</span>
          <input type="text" class="settings-input" name="playerName" value="${escapeHtml(d.name)}" placeholder="Имя участника" />
        </label>
        <label class="settings-field">
          <span class="settings-field__label">Username в Telegram</span>
          <input type="text" class="settings-input" name="playerUsername" value="${escapeHtml(d.username)}" placeholder="@username" />
        </label>
        <label class="settings-field">
          <span class="settings-field__label">Роль / статус</span>
          <select class="settings-select" name="playerRole">
            <option value="player" ${d.role === "player" ? "selected" : ""}>Игрок</option>
            <option value="admin" ${d.role === "admin" ? "selected" : ""}>Организатор / админ</option>
            <option value="guest" ${d.role === "guest" ? "selected" : ""}>Гость</option>
          </select>
        </label>
        <label class="settings-field">
          <span class="settings-field__label">Заметка</span>
          <input type="text" class="settings-input" name="playerNote" value="${escapeHtml(d.note)}" placeholder="Амплуа, примечание" />
        </label>
      </div>

      <label class="settings-toggle">
        <span class="settings-toggle__text">
          <span class="settings-toggle__title">Испытательный период / новичок</span>
          <span class="settings-toggle__hint">Отметить участника для контроля посещаемости</span>
        </span>
        <input type="checkbox" class="settings-toggle__checkbox" name="playerTrial" ${d.isTrial ? "checked" : ""} />
      </label>

      <div class="settings-actions">
        <button type="button" class="settings-btn" data-action="reset-player">Очистить</button>
        <button type="button" class="settings-btn settings-btn--primary" data-action="save-player">Сохранить участника</button>
      </div>
    </section>

    <section class="settings-card">
      <div class="settings-field">
        <span class="settings-field__label">Поиск по участникам</span>
        <input type="search" class="settings-input" name="playerSearch" value="${escapeHtml(d.search)}" placeholder="Имя или @username..." />
      </div>
      <div class="settings-list">${listHtml}</div>
    </section>
  `;
}

function renderActivitiesTab(draft, state) {
  const d = draft.activities;
  const activities = Array.isArray(state.activities) ? state.activities : [];

  const listHtml = activities.length
    ? activities
        .map((act, idx) => `
          <div class="settings-list-item">
            <div class="settings-list-item__meta">
              <span class="settings-list-item__title">${escapeHtml(act.name || act.title || `Активность #${idx + 1}`)}</span>
              <span class="settings-list-item__sub">${escapeHtml(act.code || "")} · ${escapeHtml(act.category || "базовая")}</span>
            </div>
            <span class="settings-badge">${act.enabled === false ? "Выкл." : "Активна"}</span>
          </div>
        `)
        .join("")
    : `<div class="settings-empty">В базе активностей пока пусто</div>`;

  return `
    <section class="settings-card">
      <div class="settings-card__header">
        <div>
          <h2 class="settings-card__title">База активностей группы</h2>
          <p class="settings-card__desc">Добавление и редактирование активностей для группы в базе активностей</p>
        </div>
        <span class="settings-badge">6 / 7</span>
      </div>

      <div class="settings-grid">
        <label class="settings-field">
          <span class="settings-field__label">Название активности</span>
          <input type="text" class="settings-input" name="actName" value="${escapeHtml(d.name)}" placeholder="Например: Подача в сетку" />
        </label>
        <label class="settings-field">
          <span class="settings-field__label">Код / ключ</span>
          <input type="text" class="settings-input" name="actCode" value="${escapeHtml(d.code)}" placeholder="Например: serve_error" />
        </label>
        <label class="settings-field">
          <span class="settings-field__label">Категория</span>
          <select class="settings-select" name="actCategory">
            <option value="match" ${d.category === "match" ? "selected" : ""}>Игровое действие</option>
            <option value="bonus" ${d.category === "bonus" ? "selected" : ""}>Бонус / достижение</option>
            <option value="penalty" ${d.category === "penalty" ? "selected" : ""}>Штраф / ошибка</option>
          </select>
        </label>
      </div>

      <label class="settings-toggle">
        <span class="settings-toggle__text">
          <span class="settings-toggle__title">Активность доступна для выбора</span>
          <span class="settings-toggle__hint">Включает или скрывает активность при учёте</span>
        </span>
        <input type="checkbox" class="settings-toggle__checkbox" name="actEnabled" ${d.enabled ? "checked" : ""} />
      </label>

      <div class="settings-actions">
        <button type="button" class="settings-btn" data-action="reset-activity">Очистить</button>
        <button type="button" class="settings-btn settings-btn--primary" data-action="save-activity">Сохранить активность</button>
      </div>
    </section>

    <section class="settings-card">
      <h3 class="settings-card__title">Активности группы</h3>
      <div class="settings-list">${listHtml}</div>
    </section>
  `;
}

function renderVenuesTab(draft, state) {
  const d = draft.venues;
  const venues = Array.isArray(state.venues) ? state.venues : [];

  const listHtml = venues.length
    ? venues
        .map((v, idx) => `
          <div class="settings-list-item">
            <div class="settings-list-item__meta">
              <span class="settings-list-item__title">${escapeHtml(v.name || `Площадка #${idx + 1}`)}</span>
              <span class="settings-list-item__sub">${escapeHtml(v.address || "Адрес не указан")}</span>
            </div>
            <span class="settings-badge">${v.isDefault ? "Основная" : "Зал"}</span>
          </div>
        `)
        .join("")
    : `<div class="settings-empty">Площадки пока не добавлены</div>`;

  return `
    <section class="settings-card">
      <div class="settings-card__header">
        <div>
          <h2 class="settings-card__title">Площадки</h2>
          <p class="settings-card__desc">Добавление площадок и редактирование</p>
        </div>
        <span class="settings-badge">7 / 7</span>
      </div>

      <div class="settings-grid">
        <label class="settings-field">
          <span class="settings-field__label">Название площадки / зала</span>
          <input type="text" class="settings-input" name="venueName" value="${escapeHtml(d.name)}" placeholder="Название зала" />
        </label>
        <label class="settings-field">
          <span class="settings-field__label">Адрес</span>
          <input type="text" class="settings-input" name="venueAddress" value="${escapeHtml(d.address)}" placeholder="Улица, дом, ориентир" />
        </label>
        <label class="settings-field">
          <span class="settings-field__label">Примечание</span>
          <input type="text" class="settings-input" name="venueNotes" value="${escapeHtml(d.notes)}" placeholder="Вход, парковка, покрытие" />
        </label>
      </div>

      <label class="settings-toggle">
        <span class="settings-toggle__text">
          <span class="settings-toggle__title">Использовать по умолчанию</span>
          <span class="settings-toggle__hint">Подставлять эту площадку при создании новых анонсов и дней</span>
        </span>
        <input type="checkbox" class="settings-toggle__checkbox" name="venueDefault" ${d.isDefault ? "checked" : ""} />
      </label>

      <div class="settings-actions">
        <button type="button" class="settings-btn" data-action="reset-venue">Очистить</button>
        <button type="button" class="settings-btn settings-btn--primary" data-action="save-venue">Сохранить площадку</button>
      </div>
    </section>

    <section class="settings-card">
      <h3 class="settings-card__title">Список площадок</h3>
      <div class="settings-list">${listHtml}</div>
    </section>
  `;
}

function renderActiveTabPanel(activeTab, draft, state) {
  switch (activeTab) {
    case "announcements":
      return renderAnnouncementsTab(draft, state);
    case "game_day":
      return renderGameDayTab(draft, state);
    case "scoreboard":
      return renderScoreboardTab(draft, state);
    case "group_config":
      return renderGroupConfigTab(draft, state);
    case "players":
      return renderPlayersTab(draft, state);
    case "activities":
      return renderActivitiesTab(draft, state);
    case "venues":
      return renderVenuesTab(draft, state);
    default:
      return renderAnnouncementsTab(draft, state);
  }
}

export async function renderSettingsView(containerEl) {
  if (!containerEl) return;

  ensureSettingsStylesheet();

  const state = store.getState() || {};
  const draft = createInitialSettingsDraft(state);
  let activeTab = setActiveSettingsTab(getActiveSettingsTab());

  function paint() {
    containerEl.innerHTML = `
      <div class="settings-view" data-settings-root>
        ${renderTabsBar(activeTab)}
        <div class="settings-panel" data-settings-panel>
          ${renderActiveTabPanel(activeTab, draft, store.getState() || state)}
        </div>
      </div>
    `;
  }

  paint();

  bindSettingsEvents(containerEl, {
    onTabChange(nextTab) {
      activeTab = nextTab;
      paint();
    },
  });
}