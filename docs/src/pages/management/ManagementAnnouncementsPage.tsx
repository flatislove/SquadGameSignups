import React, { useEffect, useState } from "react";
import { useQuery } from "@tanstack/react-query";
import type { UserCommunity } from "../../features/communities/communities.api";
import { getSessionToken } from "../../features/auth/session-store";
import {
  createAnnouncement,
  fetchCommunityAnnouncements,
  updateAnnouncement,
  type AnnouncementCreateRequest,
  type AnnouncementResponse,
  type AnnouncementUpdateRequest,
} from "../../features/announcements/announcements.api";
import { fetchCommunityGames, type GameSummaryItem } from "../../features/match-tracker/match-tracker.api";
import { SubScreen } from "../../components/SubScreen";
import { buildApiUrl, useSignupSession } from "../../app/providers";

interface Props {
  community: UserCommunity;
  token?: string;
  apiBaseUrl?: string;
  onBack: () => void;
}

const tokenOf = (token?: string) => token?.trim() || getSessionToken() || "";
const formatTime = (value?: string | null) => (value || "").slice(0, 5);

export const ManagementAnnouncementsPage: React.FC<Props> = ({
  community,
  token,
  apiBaseUrl,
  onBack,
}) => {
  const { apiBaseUrl: sessionApiBaseUrl } = useSignupSession();
  const effectiveBaseUrl = buildApiUrl(apiBaseUrl || sessionApiBaseUrl, "").replace(/\/+$/, "");
  const communityId = String(community.id);
  const authToken = tokenOf(token);

  const gamesQuery = useQuery<GameSummaryItem[], Error>({
    queryKey: ["management-games", communityId, effectiveBaseUrl],
    queryFn: () => fetchCommunityGames(communityId),
    enabled: Boolean(communityId),
    refetchOnMount: "always",
  });

  const announcementsQuery = useQuery<AnnouncementResponse[], Error>({
    queryKey: ["announcements", communityId, effectiveBaseUrl],
    queryFn: () => fetchCommunityAnnouncements(communityId, authToken),
    enabled: Boolean(communityId && authToken),
    refetchOnMount: "always",
  });

  const [gameId, setGameId] = useState("");
  const [chatId, setChatId] = useState(String(community.chat_id || ""));
  const [title, setTitle] = useState("");
  const [body, setBody] = useState("");
  const [openSignup, setOpenSignup] = useState(true);
  const [mode, setMode] = useState<"immediate" | "scheduled">("immediate");
  const [publishAt, setPublishAt] = useState("");
  const [editing, setEditing] = useState<AnnouncementResponse | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);

  const games = gamesQuery.data ?? [];
  useEffect(() => {
    if (!gameId && games.length) setGameId(games[0].id);
  }, [gameId, games]);
  useEffect(() => {
    if (community.chat_id && !chatId) setChatId(String(community.chat_id));
  }, [chatId, community.chat_id]);

  const selected = games.find((game) => game.id === gameId);
  const reset = () => {
    setEditing(null);
    setTitle("");
    setBody("");
    setOpenSignup(true);
    setMode("immediate");
    setPublishAt("");
  };

  const submit = async (event: React.FormEvent) => {
    event.preventDefault();
    setError(null);
    setNotice(null);
    const parsedChat = Number(chatId);
    if (!Number.isSafeInteger(parsedChat) || !parsedChat) {
      setError("Укажите корректный target_chat_id.");
      return;
    }
    if (!editing && !gameId) {
      setError("Выберите игру.");
      return;
    }
    if (mode === "scheduled" && !publishAt) {
      setError("Укажите время публикации.");
      return;
    }
    setBusy(true);
    try {
      const publish_at = mode === "scheduled" ? new Date(publishAt).toISOString() : null;
      const resolvedTitle = title.trim() || selected?.title || "Игра";
      if (editing) {
        const updatePayload: AnnouncementUpdateRequest = {
          title: title.trim() || undefined,
          body,
          target_chat_id: parsedChat,
          publish_mode: mode,
          publish_at,
        };
        await updateAnnouncement(editing.id, updatePayload, authToken);
      } else {
        const createPayload = {
          community_id: communityId,
          game_id: gameId,
          title: resolvedTitle,
          body,
          target_chat_id: parsedChat,
          publish_mode: mode,
          publish_at,
          ...(openSignup ? { open_signup: true } : {}),
        } as AnnouncementCreateRequest;
        await createAnnouncement(createPayload, authToken);
      }
      await Promise.all([announcementsQuery.refetch(), gamesQuery.refetch()]);
      reset();
      setNotice(
        editing
          ? "Анонс обновлён."
          : openSignup
            ? mode === "scheduled"
              ? "Анонс запланирован, запись на игру будет доступна."
              : "Анонс опубликован, запись на игру открыта."
            : mode === "scheduled"
              ? "Анонс запланирован."
              : "Анонс опубликован."
      );
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "Не удалось сохранить анонс.");
    } finally {
      setBusy(false);
    }
  };

  const beginEdit = (item: AnnouncementResponse) => {
    setEditing(item);
    setGameId(item.game_id || "");
    setChatId(String(item.target_chat_id || community.chat_id || ""));
    setTitle(item.title || "");
    setBody(item.body || "");
    setMode(item.publish_mode === "scheduled" ? "scheduled" : "immediate");
    setPublishAt(item.publish_at ? item.publish_at.slice(0, 16) : "");
  };

  return (
    <SubScreen title="Анонсы" onBack={onBack}>
      <div data-bs-theme="dark" className="text-light d-grid gap-3">
        {error && <div className="alert alert-danger py-2 small">{error}</div>}
        {notice && <div className="alert alert-success py-2 small">{notice}</div>}
        <form onSubmit={submit} className="card bg-body-tertiary border-secondary-subtle">
          <div className="card-body d-grid gap-2">
            <div className="d-flex justify-content-between align-items-center">
              <span className="small text-uppercase text-body-secondary fw-semibold">
                {editing ? "Редактировать анонс" : "Новый анонс для записи"}
              </span>
              {editing && (
                <button
                  type="button"
                  className="btn btn-sm btn-outline-secondary"
                  onClick={reset}
                >
                  Отмена
                </button>
              )}
            </div>
            {!editing && (
              <select
                className="form-select form-select-sm"
                value={gameId}
                onChange={(e) => {
                  const nextId = e.target.value;
                  setGameId(nextId);
                  const nextGame = games.find((g) => g.id === nextId);
                  if (!title.trim() && nextGame?.title) {
                    setTitle(nextGame.title);
                  }
                }}
                disabled={busy || gamesQuery.isLoading}
              >
                <option value="">— выберите игру —</option>
                {games.map((game) => (
                  <option key={game.id} value={game.id}>
                    {game.title} · {game.game_date} {formatTime(game.start_time)}
                  </option>
                ))}
              </select>
            )}
            <input
              className="form-control form-control-sm"
              placeholder="Заголовок"
              value={title}
              onChange={(e) => setTitle(e.target.value)}
              disabled={busy}
            />
            <textarea
              className="form-control form-control-sm"
              rows={4}
              placeholder="Текст анонса (без ссылки на площадку)"
              value={body}
              onChange={(e) => setBody(e.target.value)}
              disabled={busy}
            />
            <input
              type="number"
              className="form-control form-control-sm"
              placeholder="target_chat_id"
              value={chatId}
              onChange={(e) => setChatId(e.target.value)}
              disabled={busy}
            />
            {!editing && (
              <div className="form-check form-switch my-1">
                <input
                  id="announcement-open-signup"
                  type="checkbox"
                  className="form-check-input"
                  checked={openSignup}
                  onChange={(e) => setOpenSignup(e.target.checked)}
                  disabled={busy}
                />
                <label htmlFor="announcement-open-signup" className="form-check-label small">
                  Открыть запись на игру после публикации
                </label>
              </div>
            )}
            <div className="row g-2">
              <div className="col-6">
                <select
                  className="form-select form-select-sm"
                  value={mode}
                  onChange={(e) => setMode(e.target.value as "immediate" | "scheduled")}
                  disabled={busy}
                >
                  <option value="immediate">Сейчас</option>
                  <option value="scheduled">По расписанию</option>
                </select>
              </div>
              {mode === "scheduled" && (
                <div className="col-6">
                  <input
                    type="datetime-local"
                    className="form-control form-control-sm"
                    value={publishAt}
                    onChange={(e) => setPublishAt(e.target.value)}
                    disabled={busy}
                  />
                </div>
              )}
            </div>
            <button disabled={busy} className="btn btn-info text-dark fw-semibold">
              {busy
                ? "Сохранение..."
                : editing
                  ? "Сохранить и обновить Telegram"
                  : "Создать анонс"}
            </button>
          </div>
        </form>
        <section className="card bg-body-tertiary border-secondary-subtle">
          <div className="card-body">
            <div className="small text-uppercase text-body-secondary fw-semibold mb-2">
              Анонсы
            </div>
            {announcementsQuery.isLoading ? (
              <div className="small text-body-secondary">Загрузка...</div>
            ) : (announcementsQuery.data ?? []).length === 0 ? (
              <div className="small text-body-secondary">Анонсов пока нет.</div>
            ) : (
              <div className="d-grid gap-2">
                {(announcementsQuery.data ?? []).map((item) => (
                  <button
                    key={item.id}
                    type="button"
                    className="btn text-start border border-secondary-subtle text-light"
                    onClick={() => beginEdit(item)}
                  >
                    <div className="fw-semibold">{item.title || "Анонс"}</div>
                    <div className="small text-body-secondary">
                      {item.status} · chat {item.target_chat_id ?? "—"}
                      {item.publish_at
                        ? ` · ${new Date(item.publish_at).toLocaleString("ru-RU")}`
                        : ""}
                    </div>
                  </button>
                ))}
              </div>
            )}
          </div>
        </section>
      </div>
    </SubScreen>
  );
};
