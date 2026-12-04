import { store } from "../../../../app/store.js";
import {
  resolveChatId,
  toValidChatId,
  resolveDateValue,
  normalizeTimeValue,
  normalizeVenuesList,
  extractGroupSettingsObject,
  buildAnnouncementInitialValues,
} from "./helpers.js";
import { mapAnnouncementItems } from "./list.js";
import {
  applyGroupDefaultsToTarget,
  loadGroupDefaultsForTarget,
  loadVenuesForTarget,
  loadAnnouncementsForTarget,
} from "./defaults.js";
import { persistAnnouncement } from "./persistence.js";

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
      formOpen: false,
      submitting: false,
      error: "",
      statusMessage: "",
      _activeChatId: initialChatId,
      _unsubscribeStore: null,

      get modalOpen() {
        return this.formOpen;
      },

      set modalOpen(value) {
        this.formOpen = Boolean(value);
      },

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
              selectEl.dispatchEvent(new Event("change", { bubbles: true }));
            }
          });
        }
      },

      _syncFormInputsToDom() {
        this._syncSelectedVenue();
        const root = this.$root;
        if (!root) return;

        const setInputValue = (selector, val) => {
          const el = root.querySelector(selector);
          if (!el || val === undefined || val === null) return;
          const nextStr = String(val);
          if (el.value !== nextStr) {
            el.value = nextStr;
            el.dispatchEvent(new Event("input", { bubbles: true }));
            el.dispatchEvent(new Event("change", { bubbles: true }));
          }
        };

        setInputValue('input[name="annDate"]', this.date || "");
        setInputValue('input[name="annStartTime"]', this.startTime || "");
        setInputValue('input[name="annEndTime"]', this.endTime || "");
        setInputValue('input[name="annPrice"]', this.price ?? 0);
        setInputValue('input[name="annSpotsLimit"]', this.spotsLimit ?? 18);
        setInputValue('input[name="annOrganizerName"]', this.organizerName || "");
        setInputValue('input[name="annOrganizerRequisites"]', this.organizerRequisites || "");
      },

      applyGroupDefaults(rawSettings = {}, overwriteExisting = false) {
        applyGroupDefaultsToTarget(this, rawSettings, overwriteExisting);
        this._syncFormInputsToDom();
      },

      async loadGroupDefaultsForChat(explicitChatId = undefined, overwriteExisting = false) {
        const result = await loadGroupDefaultsForTarget(this, explicitChatId, overwriteExisting);
        this._syncFormInputsToDom();
        return result;
      },

      async loadVenuesForChat(explicitChatId = undefined) {
        const result = await loadVenuesForTarget(this, explicitChatId);
        this._syncSelectedVenue();
        return result;
      },

      async loadAnnouncementsForChat(explicitChatId = undefined) {
        return loadAnnouncementsForTarget(this, explicitChatId);
      },

      async init() {
        const latestState = store.getState() || {};
        this._activeChatId = resolveChatId(latestState.chatId);
        this.announcementsList = mapAnnouncementItems(latestState, this.venues);
        this.applyGroupDefaults(extractGroupSettingsObject(latestState), false);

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
            this.resetAnnouncement(false);
            this.applyGroupDefaults(extractGroupSettingsObject(nextState), true);
            Promise.all([
              this.loadGroupDefaultsForChat(nextChatId, true),
              this.loadVenuesForChat(nextChatId),
              this.loadAnnouncementsForChat(nextChatId),
            ]);
          } else if (Array.isArray(nextState?.venues)) {
            this.venues = normalizeVenuesList(nextState.venues, this._activeChatId);
            this._syncSelectedVenue();
          }

          this.announcementsList = mapAnnouncementItems(nextState || {}, this.venues);

          if (!this.formOpen && !this.editingId) {
            const extracted = extractGroupSettingsObject(nextState);
            if (Object.keys(extracted).length > 0) {
              this.applyGroupDefaults(extracted, false);
            }
          }
        });

        await Promise.all([
          this.loadGroupDefaultsForChat(this._activeChatId, false),
          this.loadVenuesForChat(this._activeChatId),
          this.loadAnnouncementsForChat(this._activeChatId),
        ]);
      },

      destroy() {
        if (typeof this._unsubscribeStore === "function") {
          this._unsubscribeStore();
          this._unsubscribeStore = null;
        }
      },

      handleStepBack(event) {
        if (this.formOpen && !this.submitting) {
          event?.preventDefault?.();
          this.closeForm();
        }
      },

      async openCreateForm() {
        const chatId = resolveChatId(this._activeChatId);
        this._activeChatId = chatId;
        this.resetAnnouncement(false);
        this.formOpen = true;

        await Promise.all([
          this.loadGroupDefaultsForChat(chatId, true),
          this.loadVenuesForChat(chatId),
        ]);

        if (typeof this.$nextTick === "function") {
          this.$nextTick(() => this._syncFormInputsToDom());
        } else {
          this._syncFormInputsToDom();
        }
      },

      openEditForm(ann) {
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
        this.formOpen = true;

        if (typeof this.$nextTick === "function") {
          this.$nextTick(() => this._syncFormInputsToDom());
        } else {
          this._syncFormInputsToDom();
        }
      },

      closeForm() {
        if (this.submitting) return;
        this.error = "";
        this.formOpen = false;
      },

      openCreateModal() {
        return this.openCreateForm();
      },

      openEditModal(ann) {
        return this.openEditForm(ann);
      },

      closeModal() {
        return this.closeForm();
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

      async submitAnnouncement() {
        if (this.publishMode === "scheduled") {
          return persistAnnouncement(this, { publishNow: false });
        }
        this.publishMode = "immediate";
        this.publishDate = "";
        this.publishTime = "";
        return persistAnnouncement(this, { publishNow: true });
      },
    };
  };
}