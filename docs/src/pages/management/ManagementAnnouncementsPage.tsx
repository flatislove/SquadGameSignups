import React, { useEffect, useMemo, useRef, useState } from "react";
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
import {
  fetchCommunityGames,
  type GameSummaryItem,
} from "../../features/match-tracker/match-tracker.api";
import { SubScreen } from "../../components/SubScreen";
import { buildApiUrl, useSignupSession } from "../../app/providers";

interface Props {
  community: UserCommunity;
  token?: string;
  apiBaseUrl?: string;
  onBack: () => void;
}

interface CommunityPresetItem {
  id: string;
  name: string;
  isDefault: boolean;
  title?: string;
  body?: string;
  targetChatId?: number | null;
  openSignup?: boolean;
  publishMode?: "immediate" | "scheduled";
  publishAt?: string;
  gameId?: string;
}

const tokenOf = (token?: string) => token?.trim() || getSessionToken() || "";
const formatTime = (value?: string | null) => (value || "").slice(0, 5);

function unwrapJsonObject(raw: unknown): Record<string, unknown> {
  if (!raw || typeof raw !== "object") return {};
  const obj = raw as Record<string, unknown>;
  if (obj.data && typeof obj.data === "object" && !Array.isArray(obj.data)) {
    return obj.data as Record<string, unknown>;
  }
  return obj;
}

function parsePresetItem(raw: unknown, index: number): CommunityPresetItem | null {
  if (!raw || typeof raw !== "object") return null;
  const item = raw as Record<string, unknown>;
  const settings =
    item.settings && typeof item.settings === "object" && !Array.isArray(item.settings)
      ? (item.settings as Record<string, unknown>)
      : item;

  const rawChat =
    settings.target_chat_id ??
    settings.targetChatId ??
    settings.chat_id ??
    settings.chatId ??
    item.target_chat_id ??
    item.chat_id ??
    null;
  const parsedChat =
    typeof rawChat === "number"
      ? rawChat
      : typeof rawChat === "string" && rawChat.trim()
        ? Number(rawChat.trim())
        : null;

  const rawMode = String(
    settings.publish_mode ?? settings.publishMode ?? settings.mode ?? ""
  )
    .trim()
    .toLowerCase();
  const publishMode: "immediate" | "scheduled" | undefined =
    rawMode === "scheduled" ? "scheduled" : rawMode === "immediate" ? "immediate" : undefined;

  const rawPublishAt = String(
    settings.publish_at ?? settings.publishAt ?? ""
  ).trim();

  const rawOpenSignup =
    settings.open_signup ?? settings.openSignup ?? item.open_signup ?? undefined;

  const name = String(
    item.name ?? item.preset_name ?? settings.preset_name ?? settings.name ?? `Пресет #${index + 1}`
  ).trim();

  const title =
    typeof (settings.title ?? settings.announcement_title ?? item.title) === "string"
      ? String(settings.title ?? settings.announcement_title ?? item.title)
      : undefined;

  const body =
    typeof (settings.body ?? settings.announcement_body ?? settings.text ?? item.body) === "string"
      ? String(settings.body ?? settings.announcement_body ?? settings.text ?? item.body)
      : undefined;

  const gameId =
    typeof (settings.game_id ?? settings.gameId ?? item.game_id) === "string"
      ? String(settings.game_id ?? settings.gameId ?? item.game_id)
      : undefined;

  return {
    id: String(item.id ?? item.preset_id ?? `preset-${index}`),
    name,
    isDefault: Boolean(
      item.is_default ?? item.isDefault ?? settings.is_default ?? settings.isDefault ?? index === 0
    ),
    title,
    body,
    targetChatId:
      parsedChat !== null && Number.isSafeInteger(parsedChat) && parsedChat !== 0
        ? parsedChat
        : null,
    openSignup: typeof rawOpenSignup === "boolean" ? rawOpenSignup : undefined,
    publishMode,
    publishAt: rawPublishAt ? rawPublishAt.slice(0, 16) : undefined,
    gameId,
  };
}

function applyGamePlaceholders(template: string, game?: GameSummaryItem): string {
  if (!template) return "";
  if (!game) return template;
  return template
    .replace(/\{title\}/gi, game.title || "")
    .replace(/\{game_title\}/gi, game.title || "")
    .replace(/\{date\}/gi, game.game_date || "")
    .replace(/\{game_date\}/gi, game.game_date || "")
    .replace(/\{time\}/gi, formatTime(game.start_time))
    .replace(/\{start_time\}/gi, formatTime(game.start_time));
}

async function fetchCommunityPresets(
  baseUrl: string,
  communityId: string,
  authToken: string
): Promise<CommunityPresetItem[]> {
  const headers: Record<string, string> = {};
  if (authToken) {
    headers.Authorization = `Bearer ${authToken}`;
  }

  const candidatePaths = [
    `/communities/${communityId}/presets`,
    `/communities/${communityId}/game-presets`,
    `/communities/${communityId}/settings`,
  ];

  for (const path of candidatePaths) {
    const res = await fetch(`${baseUrl}${path}`, { headers });
    if (res.status === 404) {
      continue;
    }
    if (!res.ok) {
      throw new Error(`Не удалось загрузить пресеты (${res.status})`);
    }

    const json = await res.json();
    const root = unwrapJsonObject(json);
    const listCandidate = Array.isArray(json)
      ? json
      : Array.isArray(root.presets)
        ? root.presets
        : Array.isArray(root.items)
          ? root.items
          : Array.isArray(root.game_presets)
            ? root.game_presets
            : [];

    if (listCandidate.length > 0) {
      return listCandidate
        .map((item, idx) => parsePresetItem(item, idx))
        .filter((p): p is CommunityPresetItem => p !== null);
    }

    if (root.settings && typeof root.settings === "object") {
      const single = parsePresetItem(root, 0);
      return single ? [single] : [];
    }
  }

  return [];
}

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
    queryFn: () => fetchCommunityAnnouncements(communityId, authToken, effectiveBaseUrl),
    enabled: Boolean(communityId && authToken),
    refetchOnMount: "always",
  });

  const presetsQuery = useQuery<CommunityPresetItem[], Error>({
    queryKey: ["community-game-presets", communityId, effectiveBaseUrl],
    queryFn: () => fetchCommunityPresets(effectiveBaseUrl, communityId, authToken),
    enabled: Boolean(communityId),
    refetchOnMount: "always",
  });

  const presets = useMemo(() => presetsQuery.data ?? [], [presetsQuery.data]);
  const defaultPreset = useMemo(
    () => presets.find((p) => p.isDefault) ?? presets[0] ?? null,
    [presets]
  );

  const [selectedPresetId, setSelectedPresetId] = useState<string>("");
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

  const appliedDefaultCommunityRef = useRef<string | null>(null);
  const games = useMemo(() => gamesQuery.data ?? [], [gamesQuery.data]);
  const selectedGame = useMemo(
    () => games.find((game) => game.id === gameId),
    [games, gameId]
  );

  const applyPresetToForm = (preset: CommunityPresetItem, targetGame?: GameSummaryItem) => {
    setSelectedPresetId(preset.id);
    if (preset.gameId && games.some((g) => g.id === preset.gameId)) {
      setGameId(preset.gameId);
    }
    if (preset.targetChatId) {
      setChatId(String(preset.targetChatId));
    } else if (community.chat_id) {
      setChatId(String(community.chat_id));
    }
    if (typeof preset.title === "string") {
      setTitle(applyGamePlaceholders(preset.title, targetGame));
    }
    if (typeof preset.body === "string") {
      setBody(applyGamePlaceholders(preset.body, targetGame));
    }
    if (typeof preset.openSignup === "boolean") {
      setOpenSignup(preset.openSignup);
    }
    if (preset.publishMode) {
      setMode(preset.publishMode);
    }
    if (typeof preset.publishAt === "string") {
      setPublishAt(preset.publishAt);
    }
  };

  useEffect(() => {
    appliedDefaultCommunityRef.current = null;
    setSelectedPresetId("");
  }, [communityId]);

  useEffect(() => {
    if (!gameId && games.length) {
      const preferredId =
        defaultPreset?.gameId && games.some((g) => g.id === defaultPreset.gameId)
          ? defaultPreset.gameId
          : games[0].id;
      setGameId(preferredId);
    }
  }, [defaultPreset, gameId, games]);

  useEffect(() => {
    if (community.chat_id && !chatId) {
      setChatId(String(community.chat_id));
    }
  }, [chatId, community.chat_id]);

  useEffect(() => {
    if (editing) return;
    if (!defaultPreset) return;
    if (appliedDefaultCommunityRef.current === communityId) return;

    appliedDefaultCommunityRef.current = communityId;
    const initialGame =
      (defaultPreset.gameId && games.find((g) => g.id === defaultPreset.gameId)) ||
      games.find((g) => g.id === gameId) ||
      games[0];
    applyPresetToForm(defaultPreset, initialGame);
  }, [communityId, defaultPreset, editing, gameId, games]);

  const reset = () => {
    setEditing(null);
    if (defaultPreset) {
      applyPresetToForm(defaultPreset, selectedGame ?? games[0]);
    } else {
      setTitle("");
      setBody("");
      setOpenSignup(true);
      setMode("immediate");
      setPublishAt("");
    }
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
      const resolvedTitle = title.trim() || selectedGame?.title || "Игра";
      const activePresetId = selectedPresetId || defaultPreset?.id || null;

      if (editing) {
        const updatePayload: AnnouncementUpdateRequest = {
          title: title.trim() || undefined,
          body,
          target_chat_id: parsedChat,
          publish_mode: mode,
          publish_at,
        };
        await updateAnnouncement(editing.id, updatePayload, authToken, effectiveBaseUrl);
      } else {
        const createPayload: AnnouncementCreateRequest = {
          community_id: communityId,
          game_id: gameId,
          preset_id: activePresetId,
          title: resolvedTitle,
          body,
          target_chat_id: parsedChat,
          publish_mode: mode,
          publish_at,
          ...(openSignup ? { open_signup: true } : {}),
        };
        await createAnnouncement(createPayload, authToken, effectiveBaseUrl);
      }

      const wasEditing = Boolean(editing);
      await Promise.all([announcementsQuery.refetch(), gamesQuery.refetch()]);
      reset();
      setNotice(
        wasEditing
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

  const announcements = announcementsQuery.data ?? [];

  return (
    <SubScreen title="Анонсы" onBack={onBack}>
      <div data-bs-theme="dark" className="text-light d-grid gap-3">
        {error && <div className="alert alert-danger py-2 small mb-0">{error}</div>}
        {notice && <div className="alert alert-success py-2 small mb-0">{notice}</div>}

        {/* Блок 1: Форма создания / редактирования анонса */}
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

            {!editing && presets.length > 0 && (
              <div className="d-grid gap-1">
                <label className="small text-body-secondary">
                  Пресет настроек по умолчанию
                </label>
                <select
                  className="form-select form-select-sm"
                  value={selectedPresetId || defaultPreset?.id || ""}
                  onChange={(e) => {
                    const chosen = presets.find((p) => p.id === e.target.value);
                    if (chosen) {
                      applyPresetToForm(chosen, selectedGame);
                    }
                  }}
                  disabled={busy || presetsQuery.isLoading}
                >
                  {presets.map((preset) => (
                    <option key={preset.id} value={preset.id}>
                      {preset.name}
                      {preset.isDefault ? " (по умолчанию)" : ""}
                    </option>
                  ))}
                </select>
              </div>
            )}

            {!editing && (
              <select
                className="form-select form-select-sm"
                value={gameId}
                onChange={(e) => {
                  const nextId = e.target.value;
                  setGameId(nextId);
                  const nextGame = games.find((g) => g.id === nextId);
                  const activePreset =
                    presets.find((p) => p.id === selectedPresetId) ?? defaultPreset;
                  if (activePreset?.title) {
                    setTitle(applyGamePlaceholders(activePreset.title, nextGame));
                  } else if (!title.trim() && nextGame?.title) {
                    setTitle(nextGame.title);
                  }
                  if (activePreset?.body) {
                    setBody(applyGamePlaceholders(activePreset.body, nextGame));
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
              <div className={mode === "scheduled" ? "col-6" : "col-12"}>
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

        {/* Блок 2: Карточки прошлых анонсов */}
        <section className="card bg-body-tertiary border-secondary-subtle">
          <div className="card-body">
            <div className="small text-uppercase text-body-secondary fw-semibold mb-2">
              Прошлые анонсы
            </div>
            {announcementsQuery.isLoading ? (
              <div className="small text-body-secondary">Загрузка...</div>
            ) : announcements.length === 0 ? (
              <div className="small text-body-secondary">Прошлых анонсов пока нет.</div>
            ) : (
              <div className="d-grid gap-2">
                {announcements.map((item) => (
                  <div
                    key={item.id}
                    role="button"
                    tabIndex={0}
                    className="card bg-dark border-secondary-subtle text-light"
                    style={{ cursor: "pointer" }}
                    onClick={() => beginEdit(item)}
                    onKeyDown={(e) => {
                      if (e.key === "Enter" || e.key === " ") {
                        e.preventDefault();
                        beginEdit(item);
                      }
                    }}
                  >
                    <div className="card-body py-2 px-3">
                      <div className="d-flex justify-content-between align-items-start gap-2">
                        <div className="fw-semibold">{item.title || "Анонс"}</div>
                        <span className="badge text-bg-secondary">{item.status}</span>
                      </div>
                      {item.body && (
                        <div className="small text-body-secondary mt-1 text-break">
                          {item.body}
                        </div>
                      )}
                      <div className="small text-body-secondary mt-1">
                        chat {item.target_chat_id ?? "—"}
                        {item.publish_at
                          ? ` · ${new Date(item.publish_at).toLocaleString("ru-RU")}`
                          : ""}
                      </div>
                    </div>
                  </div>
                ))}
              </div>
            )}
          </div>
        </section>
      </div>
    </SubScreen>
  );
};
