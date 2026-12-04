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

function runAfterRender(component, fn) {
  const execute = () => {
    try {
      fn();
    } catch (err) {
      console.warn("Announcements UI sync error:", err);
    }
  };

  if (typeof component?.$nextTick === "function") {
    component.$nextTick(() => {
      execute();
      if (typeof window !== "undefined" && typeof window.requestAnimationFrame === "function") {
        window.requestAnimationFrame(execute);
      } else {
        setTimeout(execute, 0);
      }
    });
  } else {
    execute();
  }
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

      _resolveVenueMatch() {
        if (!this.venueId || !Array.isArray(this.venues) || this.venues.length === 0) {
          return;
        }
        const target = String(this.venueId).trim();
        const byId = this.venues.find((v) => String(v.id).trim() === target);
        if (byId) {
          this.venueId = String(byId.id);
          return;
        }
        const byName = this.venues.find(
          (v) => String(v.name || "").trim().toLowerCase() === target.toLowerCase()
        );
        if (byName) {
          this.venueId = String(byName.id);
        }
      },

      _syncSelectedVenue() {
        this._resolveVenueMatch();

        runAfterRender(this, () => {
          const selectEl = this.$root?.querySelector?.('select[name="annVenueId"]');
          if (!selectEl) return;
          const desired = this.venueId ? String(this.venueId) : "";
          if (desired && selectEl.value !== desired) {
            const hasOption = Array.from(selectEl.options || []).some(
              (opt) => String(opt.value) === desired
            );
            if (hasOption) {
              selectEl.value = desired;
              selectEl.dispatchEvent(new Event("change", { bubbles: true }));
            }
          }
        });
      },

      _syncFormInputsToDom() {
        this._resolveVenueMatch();

        runAfterRender(this, () => {
          const root = this.$root;
          if (!root) return;

          const syncField = (selector, value) => {
            const el = root.querySelector(selector);
            if (!el || value === undefined || value === null) return;
            const nextVal = String(value);
            if (el.value !== nextVal) {
              el.value = nextVal;
              el.dispatchEvent(new Event("input", { bubbles: true }));
              el.dispatchEvent(new Event("change", { bubbles: true }));
            }
          };

          syncField('input[name="annDate"]', this.date ?? "");
          syncField('input[name="annStartTime"]', this.startTime ?? "");
          syncField('input[name="annEndTime"]', this.endTime ?? "");
          syncField('input[name="annPrice"]', this.price ?? 0);
          syncField('input[name="annSpotsLimit"]', this.spotsLimit ?? 18);
          syncField('input[name="annOrganizerName"]', this.organizerName ?? "");
          syncField('input[name="annOrganizerRequisites"]', this.organizerRequisites ?? "");

          const selectEl = root.querySelector('select[name="annVenueId"]');
          if (selectEl && this.venueId) {
            const desiredVenue = String(this.venueId);
            const hasOption = Array.from(selectEl.options || []).some(
              (opt) => String(opt.value) === desiredVenue
            );
            if (hasOption && selectEl.value !== desiredVenue) {
              selectEl.value = desiredVenue;
              selectEl.dispatchEvent(new Event("change", { bubbles: true }));
            }
          }
        });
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
        this._syncFormInputsToDom();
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
            if (!this.formOpen) {
              this.resetAnnouncement(false);
              this.applyGroupDefaults(extractGroupSettingsObject(nextState), true);
            }
            Promise.all([
              this.loadGroupDefaultsForChat(nextChatId, !this.formOpen || !this.editingId),
              this.loadVenuesForChat(nextChatId),
              this.loadAnnouncementsForChat(nextChatId),
            ]);
            return;
          }

          if (Array.isArray(nextState?.venues)) {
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

        this._syncFormInputsToDom();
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

        this._syncFormInputsToDom();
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