import { apiRequest } from "../../../../shared/api/client.js";
import { store } from "../../../../app/store.js";
import {
  resolveChatId,
  toValidChatId,
  toNonNegativeNumber,
  toPositiveInt,
  resolveDateValue,
  normalizeTimeValue,
  normalizeReminders,
  normalizeVenuesList,
  pickFirst,
  extractGroupSettingsObject,
  buildAnnouncementInitialValues,
} from "./helpers.js";

const STATUS_LABELS = {
  published: "Опубликован",
  open: "Опубликован",
  scheduled: "Запланирован",
  draft: "Черновик",
  closed: "Закрыт",
};

function normalizeAnnouncementStatus(rawStatus, publishAt = null) {
  const s = String(rawStatus || "").trim().toLowerCase();
  if (s === "closed" || s === "finished" || s === "archived") return "closed";
  if (s === "scheduled") return "scheduled";
  if (s === "draft") return "draft";
  if (s === "published" || s === "open" || s === "active") return "published";
  if (publishAt) return "scheduled";
  return "published";
}

function mapAnnouncementItems(state = {}, venues = []) {
  const safeState = state && typeof state === "object" ? state : {};
  const rawItems = [];

  if (Array.isArray(safeState.announcementsList)) {
    rawItems.push(...safeState.announcementsList);
  } else if (Array.isArray(safeState.announcements?.items)) {
    rawItems.push(...safeState.announcements.items);
  } else if (Array.isArray(safeState.announcements)) {
    rawItems.push(...safeState.announcements);
  }

  if (Array.isArray(safeState.games)) {
    rawItems.push(...safeState.games);
  }

  const venueMap = new Map(
    (Array.isArray(venues) ? venues : []).map((v) => [String(v.id), v.name])
  );

  const seen = new Set();
  const result = [];

  for (let i = 0; i < rawItems.length; i += 1) {
    const item = rawItems[i];
    if (!item || typeof item !== "object") continue;

    const id = String(item.id ?? item.game_id ?? item.announcement_id ?? `ann_${i}`);
    if (seen.has(id)) continue;
    seen.add(id);

    const date = resolveDateValue(
      pickFirst([item], ["date", "game_date", "day"], "")
    );
    const startTime = normalizeTimeValue(
      pickFirst([item], ["startTime", "start_time", "time_start"], "")
    );
    const endTime = normalizeTimeValue(
      pickFirst([item], ["endTime", "end_time", "time_end"], "")
    );
    const venueRaw = pickFirst(
      [item],
      ["venueId", "venue_id", "venue_name", "venue"],
      ""
    );
    const venueId =
      venueRaw && typeof venueRaw === "object"
        ? String(venueRaw.id ?? venueRaw.venue_id ?? "")
        : String(venueRaw || "");
    const venueName =
      venueMap.get(venueId) ||
      (typeof venueRaw === "object" && venueRaw?.name) ||
      (venueId && !/^\d+$/.test(venueId) ? venueId : "") ||
      "Без площадки";

    const price = toNonNegativeNumber(
      pickFirst([item], ["price", "entry_fee", "base_price", "cost"], 0),
      0
    );
    const spotsLimit = toPositiveInt(
      pickFirst([item], ["spotsLimit", "player_limit", "spots_count", "max_players"], 18),
      18
    );
    const organizerName = String(
      pickFirst([item], ["organizerName", "organizer_name", "organizer"], "") ?? ""
    );
    const organizerRequisites = String(
      pickFirst([item], ["organizerRequisites", "payment_details", "requisites"], "") ?? ""
    );

    const rawPublishAt = pickFirst(
      [item],
      ["publishAt", "publish_at", "scheduled_at"],
      ""
    );
    let publishDate = resolveDateValue(
      pickFirst([item], ["publishDate", "publish_date"], "")
    );
    let publishTime = normalizeTimeValue(
      pickFirst([item], ["publishTime", "publish_time"], "")
    );
    if (rawPublishAt && (!publishDate || !publishTime)) {
      const dt = new Date(rawPublishAt);
      if (!Number.isNaN(dt.getTime())) {
        if (!publishDate) publishDate = formatDateIso(dt);
        if (!publishTime) {
          publishTime = `${String(dt.getHours()).padStart(2, "0")}:${String(dt.getMinutes()).padStart(2, "0")}`;
        }
      }
    }

    const status = normalizeAnnouncementStatus(
      pickFirst([item], ["status", "announcement_status", "state"], ""),
      rawPublishAt
    );
    const publishMode =
      status === "scheduled" || publishDate || publishTime ? "scheduled" : "immediate";

    const reminders = normalizeReminders(
      Array.isArray(item.reminders)
        ? item.reminders
        : Array.isArray(item.payment_reminders)
          ? item.payment_reminders
          : []
    );

    const timeRange =
      startTime && endTime ? `${startTime}–${endTime}` : startTime || "";
    const title = [date || "Без даты", timeRange].filter(Boolean).join(" · ");
    const metaParts = [venueName, `${price} тг`, `до ${spotsLimit} мест`];
    if (status === "scheduled" && (publishDate || publishTime)) {
      metaParts.push(`публ.: ${[publishDate, publishTime].filter(Boolean).join(" ")}`);
    }

    result.push({
      id,
      raw: item,
      title,
      metaText: metaParts.join(" · "),
      status,
      statusLabel: STATUS_LABELS[status] || status,
      date,
      startTime,
      endTime,
      venueId,
      price,
      spotsLimit,
      organizerName,
      organizerRequisites,
      reminders,
      publishMode,
      publishDate,
      publishTime,
    });
  }

  return result;
}

function formatDateIso(d) {
  const year = d.getFullYear();
  const month = String(d.getMonth() + 1).padStart(2, "0");
  const day = String(d.getDate()).padStart(2, "0");
  return `${year}-${month}-${day}`;
}

export function createAnnouncementsSectionFactory(getContext) {
  return () => {
    const { draft: fallbackDraft, state: fallbackState } = getContext();
    const currentState = store.getState() || fallbackState || {};
    const currentDraft = fallbackDraft || {};
    const initialValues = buildAnnouncementInitialValues(currentDraft, currentState);
    const initialChatId = resolveChatId(currentState?.chatId);
    const initialVenues = normalizeVenuesList(currentState?.venues, initialChatId);

    return {
      ...initialValues,
      venues: initialVenues,
      announcementsList: mapAnnouncementItems(currentState, initialVenues),
      statusFilter: "all",
      modalOpen: false,
      submitting: false,
      error: "",
      statusMessage: "",
      _activeChatId: initialChatId,
      _unsubscribeStore: null,

      get filteredAnnouncements() {
        const list = Array.isArray(this.announcementsList) ? this.announcementsList : [];
        if (this.statusFilter === "all") return list;
        return list.filter((item) => item.status === this.statusFilter);
      },

      _isMounted() {
        return Boolean(this.$root && this.$root.isConnected);
      },

      _syncSelectedVenue() {
        if (!this.venueId || !Array.isArray(this.venues) || this.venues.length === 0) return;
        const target = String(this.venueId).trim();
        const byId = this.venues.find((v) => String(v.id) === target);
        if (byId) {
          this.venueId = String(byId.id);
        } else {
          const byName = this.venues.find(
            (v) => v.name.trim().toLowerCase() === target.toLowerCase()
          );
          if (byName) {
            this.venueId = String(byName.id);
          }
        }

        if (typeof this.$nextTick === "function") {
          this.$nextTick(() => {
            const selectEl = this.$root?.querySelector?.('select[name="annVenueId"]');
            if (selectEl && selectEl.value !== String(this.venueId)) {
              selectEl.value = String(this.venueId);
            }
          });
        }
      },

      applyGroupDefaults(rawSettings = {}, overwriteExisting = false) {
        if (!rawSettings || typeof rawSettings !== "object") return;
        const settingsObj =
          rawSettings.settings &&
          typeof rawSettings.settings === "object" &&
          !Array.isArray(rawSettings.settings)
            ? { ...rawSettings, ...rawSettings.settings }
            : rawSettings;

        const dateVal = resolveDateValue(
          pickFirst(
            [settingsObj],
            ["date", "game_date", "default_date", "day", "default_day", "weekday", "game_day"],
            ""
          )
        );
        const startVal = pickFirst(
          [settingsObj],
          ["start_time", "startTime", "default_start_time", "time_start"],
          ""
        );
        const endVal = pickFirst(
          [settingsObj],
          ["end_time", "endTime", "default_end_time", "time_end"],
          ""
        );
        const venueVal = pickFirst(
          [settingsObj],
          ["venue_id", "venueId", "default_venue_id", "venue", "venue_name"],
          ""
        );
        const priceVal = pickFirst(
          [settingsObj],
          ["base_price", "basePrice", "entry_fee", "price", "default_price", "cost"],
          null
        );
        const spotsVal = pickFirst(
          [settingsObj],
          [
            "spots_count",
            "spotsCount",
            "player_limit",
            "spotsLimit",
            "max_players",
            "default_spots",
          ],
          null
        );
        const orgVal = pickFirst(
          [settingsObj],
          [
            "organizer",
            "organizer_name",
            "organizerName",
            "default_organizer",
            "organizer_title",
          ],
          ""
        );
        const reqVal = pickFirst(
          [settingsObj],
          [
            "requisites",
            "payment_details",
            "organizerRequisites",
            "default_requisites",
            "card_details",
          ],
          ""
        );

        if ((overwriteExisting || !this.date) && dateVal) {
          this.date = dateVal;
        }
        if ((overwriteExisting || !this.startTime) && startVal) {
          this.startTime = normalizeTimeValue(startVal);
        }
        if ((overwriteExisting || !this.endTime) && endVal) {
          this.endTime = normalizeTimeValue(endVal);
        }
        if (
          (overwriteExisting || !this.venueId) &&
          venueVal !== "" &&
          venueVal !== null
        ) {
          this.venueId = String(venueVal);
        }
        if (
          (overwriteExisting || this.price === 0 || this.price === "" || this.price == null) &&
          priceVal !== null &&
          priceVal !== ""
        ) {
          this.price = toNonNegativeNumber(priceVal, 0);
        }
        if (
          (overwriteExisting ||
            this.spotsLimit === 18 ||
            this.spotsLimit === "" ||
            this.spotsLimit == null) &&
          spotsVal !== null &&
          spotsVal !== ""
        ) {
          this.spotsLimit = toPositiveInt(spotsVal, 18);
        }
        if ((overwriteExisting || !this.organizerName) && orgVal) {
          this.organizerName = String(orgVal);
        }
        if ((overwriteExisting || !this.organizerRequisites) && reqVal) {
          this.organizerRequisites = String(reqVal);
        }

        if (overwriteExisting && Array.isArray(settingsObj.payment_reminders)) {
          this.reminders = normalizeReminders(settingsObj.payment_reminders);
        }

        this._syncSelectedVenue();
      },

      async loadGroupDefaultsForChat(explicitChatId = undefined, overwriteExisting = false) {
        const chatId =
          explicitChatId !== undefined
            ? resolveChatId(explicitChatId)
            : resolveChatId(this._activeChatId);
        if (chatId === null || typeof apiRequest !== "function") return;

        try {
          const res = await apiRequest(
            `/api/groups/${encodeURIComponent(String(chatId))}/settings`,
            { method: "GET" }
          );
          if (!this._isMounted()) return;
          const rawSettings =
            res?.settings && typeof res.settings === "object"
              ? res.settings
              : res && typeof res === "object"
                ? res
                : null;
          if (rawSettings) {
            this.applyGroupDefaults(rawSettings, overwriteExisting);
          }
        } catch (err) {
          if (!this._isMounted()) return;
          console.warn("Failed to load group settings for announcement:", err);
        }
      },

      async loadVenuesForChat(explicitChatId = undefined) {
        const chatId =
          explicitChatId !== undefined
            ? resolveChatId(explicitChatId)
            : resolveChatId(this._activeChatId);
        this._activeChatId = chatId;

        if (chatId === null || typeof apiRequest !== "function") {
          this.venues = normalizeVenuesList(store.getState()?.venues, chatId);
          this._syncSelectedVenue();
          return;
        }

        try {
          const res = await apiRequest(
            `/api/groups/venues?chat_id=${encodeURIComponent(String(chatId))}`,
            { method: "GET" }
          );
          if (!this._isMounted()) return;
          const list = Array.isArray(res)
            ? res
            : Array.isArray(res?.venues)
              ? res.venues
              : [];
          this.venues = normalizeVenuesList(list, chatId);
          this.announcementsList = mapAnnouncementItems(store.getState() || {}, this.venues);
          this._syncSelectedVenue();
        } catch (err) {
          if (!this._isMounted()) return;
          console.warn("Failed to load venues for announcement:", err);
        }
      },

      async init() {
        const latestState = store.getState() || {};
        this._activeChatId = resolveChatId(latestState.chatId);
        this.announcementsList = mapAnnouncementItems(latestState, this.venues);
        this.applyGroupDefaults(extractGroupSettingsObject(latestState), false);

        await Promise.all([
          this.loadGroupDefaultsForChat(this._activeChatId, false),
          this.loadVenuesForChat(this._activeChatId),
        ]);

        if (typeof this._unsubscribeStore === "function") {
          this._unsubscribeStore();
        }

        this._unsubscribeStore = store.subscribe((nextState) => {
          if (!this._isMounted()) return;
          const nextChatId = toValidChatId(nextState?.chatId);
          if (nextChatId !== null && String(nextChatId) !== String(this._activeChatId)) {
            this._activeChatId = nextChatId;
            this.error = "";
            this.statusMessage = "";
            this.modalOpen = false;
            this.resetAnnouncement(false);
            this.applyGroupDefaults(extractGroupSettingsObject(nextState), true);
            Promise.all([
              this.loadGroupDefaultsForChat(nextChatId, true),
              this.loadVenuesForChat(nextChatId),
            ]);
          } else if (Array.isArray(nextState?.venues)) {
            this.venues = normalizeVenuesList(nextState.venues, this._activeChatId);
            this._syncSelectedVenue();
          }

          this.announcementsList = mapAnnouncementItems(nextState || {}, this.venues);

          const extracted = extractGroupSettingsObject(nextState);
          if (Object.keys(extracted).length > 0) {
            this.applyGroupDefaults(extracted, false);
          }
        });
      },

      destroy() {
        if (typeof this._unsubscribeStore === "function") {
          this._unsubscribeStore();
          this._unsubscribeStore = null;
        }
      },

      openCreateModal() {
        this.resetAnnouncement(false);
        this.modalOpen = true;
      },

      openEditModal(ann) {
        if (!ann || typeof ann !== "object") return;
        this.error = "";
        this.statusMessage = "";
        this.editingId = ann.id || null;
        this.date = ann.date || "";
        this.startTime = ann.startTime || "";
        this.endTime = ann.endTime || "";
        this.venueId = ann.venueId || "";
        this.price = ann.price ?? 0;
        this.spotsLimit = ann.spotsLimit ?? 18;
        this.organizerName = ann.organizerName || "";
        this.organizerRequisites = ann.organizerRequisites || "";
        this.reminders = Array.isArray(ann.reminders) ? [...ann.reminders] : [];
        this.publishMode = ann.publishMode === "scheduled" ? "scheduled" : "immediate";
        this.publishDate = ann.publishDate || "";
        this.publishTime = ann.publishTime || "";
        this._syncSelectedVenue();
        this.modalOpen = true;
      },

      closeModal() {
        if (this.submitting) return;
        this.error = "";
        this.modalOpen = false;
      },

      addReminder() {
        const nextIndex = this.reminders.length + 1;
        this.reminders = [
          ...this.reminders,
          {
            id: `rem_${Date.now()}_${nextIndex}`,
            day: resolveDateValue(this.date) || "",
            time: normalizeTimeValue(this.startTime) || "",
          },
        ];
        window.dispatchEvent(
          new CustomEvent("settings:action", {
            detail: { action: "add-reminder", reminders: this.reminders },
          })
        );
      },

      removeReminder(reminderId) {
        this.reminders = this.reminders.filter((r) => String(r.id) !== String(reminderId));
        window.dispatchEvent(
          new CustomEvent("settings:action", {
            detail: { action: "remove-reminder", reminderId, reminders: this.reminders },
          })
        );
      },

      resetAnnouncement(emitEvent = true) {
        this.error = "";
        this.statusMessage = "";
        this.editingId = null;
        this.date = "";
        this.startTime = "";
        this.endTime = "";
        this.venueId = "";
        this.price = 0;
        this.spotsLimit = 18;
        this.organizerName = "";
        this.organizerRequisites = "";
        this.reminders = [];
        this.publishMode = "immediate";
        this.publishDate = "";
        this.publishTime = "";

        const latestState = store.getState() || {};
        this.applyGroupDefaults(extractGroupSettingsObject(latestState), true);

        if (emitEvent) {
          window.dispatchEvent(
            new CustomEvent("settings:action", {
              detail: { action: "reset-announcement" },
            })
          );
        }
      },

      async _persistAnnouncement({ publishNow = false } = {}) {
        if (this.submitting) return;

        this.error = "";
        this.statusMessage = "";

        const chatId = resolveChatId(this._activeChatId);
        if (chatId === null) {
          this.error = "Не выбрана группа (chat_id)";
          return;
        }

        const dateVal = resolveDateValue(this.date);
        const startVal = normalizeTimeValue(this.startTime);
        const endVal = normalizeTimeValue(this.endTime);

        if (!dateVal) {
          this.error = "Укажите дату игры";
          return;
        }
        if (!startVal || !endVal) {
          this.error = "Укажите время начала и окончания игры";
          return;
        }
        if (endVal <= startVal) {
          this.error = "Время окончания должно быть позже времени начала";
          return;
        }

        const isScheduled = !publishNow && this.publishMode === "scheduled";
        const pubDateVal = resolveDateValue(this.publishDate);
        const pubTimeVal = normalizeTimeValue(this.publishTime);

        if (isScheduled && (!pubDateVal || !pubTimeVal)) {
          this.error = "Укажите день и время публикации";
          return;
        }

        let publishAtIso = null;
        if (isScheduled) {
          const parsedLocal = new Date(`${pubDateVal}T${pubTimeVal}:00`);
          if (Number.isNaN(parsedLocal.getTime())) {
            this.error = "Некорректные день или время публикации";
            return;
          }
          publishAtIso = parsedLocal.toISOString();
        }

        const entryFee = toNonNegativeNumber(this.price, 0);
        const playerLimit = toPositiveInt(this.spotsLimit, 18);
        const organizerName = String(this.organizerName || "").trim();
        const paymentDetails = String(this.organizerRequisites || "").trim();
        const venueId = this.venueId ? String(this.venueId).trim() : null;

        const cleanReminders = this.reminders
          .map((r) => ({
            day: resolveDateValue(r?.day || ""),
            time: normalizeTimeValue(r?.time || ""),
          }))
          .filter((r) => r.day || r.time);

        const nextGameStatus = publishNow ? "open" : isScheduled ? "scheduled" : "draft";
        const nextAnnStatus = publishNow ? "published" : isScheduled ? "scheduled" : "draft";
        const nextPublishMode = isScheduled ? "scheduled" : "immediate";

        const gamePayload = {
          chat_id: chatId,
          venue_id: venueId,
          date: dateVal,
          start_time: startVal,
          end_time: endVal,
          entry_fee: entryFee,
          player_limit: playerLimit,
          organizer_name: organizerName,
          payment_details: paymentDetails,
          status: nextGameStatus,
          publish_at: publishAtIso,
          payment_reminders: cleanReminders,
          target_chat_ids: [chatId],
        };

        const uiPayload = {
          editingId: this.editingId || null,
          date: dateVal,
          startTime: startVal,
          endTime: endVal,
          venueId: venueId || "",
          price: entryFee,
          spotsLimit: playerLimit,
          organizerName,
          organizerRequisites: paymentDetails,
          reminders: this.reminders.map((r) => ({
            id: r.id,
            day: resolveDateValue(r.day),
            time: normalizeTimeValue(r.time),
          })),
          publishMode: nextPublishMode,
          publishDate: isScheduled ? pubDateVal : "",
          publishTime: isScheduled ? pubTimeVal : "",
        };

        this.submitting = true;
        try {
          const gameRes = this.editingId
            ? await apiRequest(`/api/games/${encodeURIComponent(String(this.editingId))}`, {
                method: "PATCH",
                body: gamePayload,
              })
            : await apiRequest("/api/games", {
                method: "POST",
                body: gamePayload,
              });

          const savedGame =
            gameRes?.game && typeof gameRes.game === "object" ? gameRes.game : gameRes;
          const gameId = savedGame?.id ?? savedGame?.game_id ?? this.editingId ?? null;

          let savedAnnouncement = null;
          if (gameId) {
            this.editingId = String(gameId);
            uiPayload.editingId = this.editingId;

            const annRes = await apiRequest(
              `/api/games/${encodeURIComponent(String(gameId))}/announcement`,
              {
                method: "POST",
                body: {
                  target_chat_ids: [chatId],
                  publish_mode: nextPublishMode,
                  publish_at: publishAtIso,
                  status: nextAnnStatus,
                  payment_reminders: cleanReminders,
                },
              }
            );
            savedAnnouncement =
              annRes?.announcement && typeof annRes.announcement === "object"
                ? annRes.announcement
                : annRes;
          }

          this.statusMessage = publishNow
            ? "Анонс опубликован в группу"
            : isScheduled
              ? `Публикация запланирована на ${pubDateVal} ${pubTimeVal}`
              : "Анонс сохранён";
          this.modalOpen = false;

          if (typeof store?.setState === "function") {
            const prevState = store.getState() || {};
            const prevGames = Array.isArray(prevState.games) ? prevState.games : [];
            const mergedRecord = {
              ...(savedGame && typeof savedGame === "object" ? savedGame : {}),
              ...gamePayload,
              ...(gameId ? { id: gameId } : {}),
              status: nextAnnStatus,
              publish_mode: nextPublishMode,
              publish_at: publishAtIso,
              payment_reminders: cleanReminders,
            };

            const nextGames = gameId
              ? (() => {
                  const exists = prevGames.some(
                    (g) => String(g?.id ?? g?.game_id) === String(gameId)
                  );
                  return exists
                    ? prevGames.map((g) =>
                        String(g?.id ?? g?.game_id) === String(gameId)
                          ? { ...g, ...mergedRecord }
                          : g
                      )
                    : [mergedRecord, ...prevGames];
                })()
              : prevGames;

            store.setState({
              ...(gameId ? { gameId } : {}),
              games: nextGames,
            });
            this.announcementsList = mapAnnouncementItems(
              { ...prevState, games: nextGames },
              this.venues
            );
          }

          window.dispatchEvent(
            new CustomEvent("settings:action", {
              detail: {
                action: isScheduled ? "schedule-announcement" : "publish-announcement",
                payload: uiPayload,
                game: savedGame,
                announcement: savedAnnouncement,
                handled: true,
              },
            })
          );
        } catch (err) {
          this.error = err?.message || "Не удалось сохранить анонс";
          console.error("Failed to save announcement:", err);
        } finally {
          this.submitting = false;
        }
      },

      async submitAnnouncement() {
        if (this.publishMode === "scheduled") {
          return this._persistAnnouncement({ publishNow: false });
        }
        this.publishMode = "immediate";
        this.publishDate = "";
        this.publishTime = "";
        return this._persistAnnouncement({ publishNow: true });
      },
    };
  };
}