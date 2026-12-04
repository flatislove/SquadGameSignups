import { apiRequest } from "../../../../shared/api/client.js";

const ACTIVE_GROUP_STORAGE_KEY = "activeGroupId";

function resolveChatId(ctx) {
  const candidate =
    ctx?.chatId ??
    ctx?.selectedDay?.chat_id ??
    ctx?.selectedDay?.chatId ??
    (typeof window !== "undefined"
      ? window.Alpine?.store?.("app")?.chatId ??
        (() => {
          try {
            return window.localStorage?.getItem(ACTIVE_GROUP_STORAGE_KEY) ?? null;
          } catch {
            return null;
          }
        })()
      : null);

  if (candidate === undefined || candidate === null || candidate === "") {
    return null;
  }
  const num = Number(candidate);
  return Number.isFinite(num) && num !== 0 ? Math.trunc(num) : candidate;
}

function toBackendMatchStatus(status) {
  const s = String(status || "active").trim().toLowerCase();
  if (s === "closed" || s === "finished" || s === "completed") return "finished";
  if (s === "cancelled") return "cancelled";
  return "active";
}

function unwrapMatchResponse(res, fallbackId) {
  const raw = res?.match && typeof res.match === "object" ? res.match : res;
  if (!raw || typeof raw !== "object") return { id: fallbackId };
  return {
    ...raw,
    id: String(raw.id ?? raw.match_id ?? fallbackId),
  };
}

export function createEmptyGameForm(defaultDate = "") {
  return {
    id: null,
    title: "",
    date: defaultDate || "",
    startTime: "",
    endTime: "",
    score: "",
    status: "active",
  };
}

export function createGamesCrudMethods() {
  return {
    openCreateGameForm() {
      this._refreshCatalogsFromStore();
      this.gameFormError = "";
      this.gameForm = createEmptyGameForm(this.selectedDay?.date || "");
      this.gameFormOpen = true;
    },

    startEditGame(match) {
      if (!match) return;
      this._refreshCatalogsFromStore();
      this.gameFormError = "";
      this.gameForm = {
        id: String(match.id),
        title: match.title || "",
        date: match.date || this.selectedDay?.date || "",
        startTime: match.startTime || "",
        endTime: match.endTime || "",
        score: match.scoreText || match.score || "",
        status:
          match.status === "closed" || match.status === "finished" ? "closed" : "active",
      };
      this.gameFormOpen = true;
    },

    cancelGameForm() {
      if (this.savingGameForm) return;
      this.gameFormOpen = false;
      this.gameFormError = "";
      this.gameForm = createEmptyGameForm(this.selectedDay?.date || "");
    },

    async saveGameForm() {
      if (!this.selectedDay || this.savingGameForm) return;
      const cleanTitle = String(this.gameForm.title || "").trim();
      if (!cleanTitle) {
        this.gameFormError = "Укажите название игры";
        return;
      }
      if (
        this.gameForm.startTime &&
        this.gameForm.endTime &&
        String(this.gameForm.endTime) <= String(this.gameForm.startTime)
      ) {
        this.gameFormError = "Время окончания должно быть позже времени начала";
        return;
      }

      this.savingGameForm = true;
      this.gameFormError = "";
      const isEdit = Boolean(this.gameForm.id);
      const fallbackId = isEdit ? String(this.gameForm.id) : `match_${Date.now()}`;
      let targetId = fallbackId;
      let serverMatch = {};

      const cleanScore = String(this.gameForm.score || "").trim();
      const backendStatus = toBackendMatchStatus(this.gameForm.status);
      const chatId = resolveChatId(this);
      const query = chatId !== null ? { chat_id: chatId } : undefined;

      const payload = {
        title: cleanTitle,
        date: this.gameForm.date || this.selectedDay.date || null,
        start_time: this.gameForm.startTime || null,
        end_time: this.gameForm.endTime || null,
        score: cleanScore,
        status: this.gameForm.status || "active",
        match_status: backendStatus,
      };

      try {
        if (typeof apiRequest === "function") {
          try {
            const dayIdEnc = encodeURIComponent(String(this.selectedDay._gid));
            const res = isEdit
              ? await apiRequest(
                  `/api/games/${dayIdEnc}/matches/${encodeURIComponent(fallbackId)}`,
                  { method: "PATCH", query, body: payload }
                )
              : await apiRequest(`/api/games/${dayIdEnc}/matches`, {
                  method: "POST",
                  query,
                  body: payload,
                });
            serverMatch = unwrapMatchResponse(res, fallbackId);
            targetId = String(serverMatch.id || fallbackId);
          } catch {
            // сохраняем локально в состоянии игрового дня при отсутствии отдельного роута
          }
        }

        const currentMatches = Array.isArray(this.selectedDay._matches)
          ? this.selectedDay._matches
          : [];
        const existingMatch = isEdit
          ? currentMatches.find((m) => String(m.id) === fallbackId)
          : null;

        const updatedItem = this._refreshMatchMeta({
          ...(existingMatch || { id: targetId, activities: [] }),
          ...serverMatch,
          id: targetId,
          title: serverMatch.title || cleanTitle,
          date: this.gameForm.date || this.selectedDay.date || "",
          startTime: this.gameForm.startTime || "",
          endTime: this.gameForm.endTime || "",
          scoreText: cleanScore || serverMatch.score || "",
          status: this.gameForm.status || "active",
        });

        const nextMatches = isEdit
          ? currentMatches.map((m) => (String(m.id) === fallbackId ? updatedItem : m))
          : [...currentMatches, updatedItem];

        this._syncGameInStoreAndList({
          ...this.selectedDay,
          _matches: nextMatches,
          matches: nextMatches,
        });

        this.gameFormOpen = false;
        this.gameForm = createEmptyGameForm(this.selectedDay?.date || "");
      } catch (err) {
        this.gameFormError = err?.message || "Не удалось сохранить игру";
      } finally {
        this.savingGameForm = false;
      }
    },

    async deleteGame(match) {
      if (!this.selectedDay || !match || this.deletingGameId) return;
      const targetId = String(match.id);
      this.deletingGameId = targetId;
      this.gameFormError = "";
      const chatId = resolveChatId(this);
      const query = chatId !== null ? { chat_id: chatId } : undefined;

      try {
        if (typeof apiRequest === "function") {
          try {
            await apiRequest(
              `/api/games/${encodeURIComponent(this.selectedDay._gid)}/matches/${encodeURIComponent(targetId)}`,
              { method: "DELETE", query }
            );
          } catch {
            // продолжаем обновление локального списка при отсутствии отдельного роута
          }
        }

        const nextMatches = (this.selectedDay._matches || []).filter(
          (m) => String(m.id) !== targetId
        );

        if (String(this.selectedGameId) === targetId) {
          this.selectedGameId = null;
          this.level = 2;
        }

        this._syncGameInStoreAndList({
          ...this.selectedDay,
          _matches: nextMatches,
          matches: nextMatches,
        });
      } catch (err) {
        this.gameFormError = err?.message || "Не удалось удалить игру";
      } finally {
        this.deletingGameId = null;
      }
    },

    openEditMatchModal(match) {
      this.startEditGame(match);
    },

    closeMatchModal() {
      this.cancelGameForm();
    },

    async saveMatchModal() {
      await this.saveGameForm();
    },
  };
}