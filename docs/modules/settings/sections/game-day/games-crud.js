import { apiRequest } from "../../../../shared/api/client.js";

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
        score: match.scoreText || "",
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
      const targetId = isEdit ? String(this.gameForm.id) : `match_${Date.now()}`;

      const payload = {
        title: cleanTitle,
        date: this.gameForm.date || this.selectedDay.date || null,
        start_time: this.gameForm.startTime || null,
        end_time: this.gameForm.endTime || null,
        score: String(this.gameForm.score || "").trim(),
        status: this.gameForm.status || "active",
      };

      try {
        if (typeof apiRequest === "function") {
          try {
            if (isEdit) {
              await apiRequest(
                `/api/games/${encodeURIComponent(this.selectedDay._gid)}/matches/${encodeURIComponent(targetId)}`,
                { method: "PATCH", body: payload }
              );
            } else {
              await apiRequest(
                `/api/games/${encodeURIComponent(this.selectedDay._gid)}/matches`,
                { method: "POST", body: payload }
              );
            }
          } catch {
            // сохраняем локально в состоянии игрового дня при отсутствии отдельного роута
          }
        }

        const currentMatches = Array.isArray(this.selectedDay._matches)
          ? this.selectedDay._matches
          : [];
        const existingMatch = isEdit
          ? currentMatches.find((m) => String(m.id) === targetId)
          : null;

        const updatedItem = this._refreshMatchMeta({
          ...(existingMatch || { id: targetId, activities: [] }),
          id: targetId,
          title: cleanTitle,
          date: this.gameForm.date || this.selectedDay.date || "",
          startTime: this.gameForm.startTime || "",
          endTime: this.gameForm.endTime || "",
          scoreText: String(this.gameForm.score || "").trim(),
          status: this.gameForm.status || "active",
        });

        const nextMatches = isEdit
          ? currentMatches.map((m) => (String(m.id) === targetId ? updatedItem : m))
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

      try {
        if (typeof apiRequest === "function") {
          try {
            await apiRequest(
              `/api/games/${encodeURIComponent(this.selectedDay._gid)}/matches/${encodeURIComponent(targetId)}`,
              { method: "DELETE" }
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