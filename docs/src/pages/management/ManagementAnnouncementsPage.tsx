import React, { useMemo, useState } from "react";
import type { UserCommunity } from "../../features/communities/communities.api";
import { SubScreen } from "../../components/SubScreen";

export type AnnouncementPublishMode = "immediate" | "scheduled";

export interface CommunityVenueOption {
  id: string;
  name: string;
  address?: string | null;
}

export interface CommunityGameOption {
  id: string;
  title: string;
  starts_at?: string;
  venue_id?: string | null;
}

export interface CreateAnnouncementPayload {
  community_id: string;
  game_id: string | null;
  venue_id: string | null;
  title: string;
  body: string;
  publish_mode: AnnouncementPublishMode;
  publish_at: string | null;
  target_chat_ids: number[];
}

interface ManagementAnnouncementsPageProps {
  community: UserCommunity;
  venues?: CommunityVenueOption[];
  games?: CommunityGameOption[];
  onCreateAnnouncement?: (payload: CreateAnnouncementPayload) => Promise<void> | void;
  onBack: () => void;
}

function extractVenuesFromCommunity(
  community: UserCommunity,
  externalVenues?: CommunityVenueOption[],
): CommunityVenueOption[] {
  if (externalVenues && externalVenues.length > 0) {
    return externalVenues;
  }

  const raw = community as unknown as Record<string, unknown>;
  const candidates = [raw.venues, raw.courts, raw.locations, raw.places];

  for (const list of candidates) {
    if (!Array.isArray(list)) continue;
    const parsed = list
      .map((item): CommunityVenueOption | null => {
        if (!item || typeof item !== "object") return null;
        const obj = item as Record<string, unknown>;
        const id = obj.id != null ? String(obj.id) : "";
        const name =
          typeof obj.name === "string"
            ? obj.name
            : typeof obj.title === "string"
              ? obj.title
              : "";
        if (!id || !name) return null;
        return {
          id,
          name,
          address: typeof obj.address === "string" ? obj.address : null,
        };
      })
      .filter((v): v is CommunityVenueOption => v !== null);

    if (parsed.length > 0) {
      return parsed;
    }
  }

  return [];
}

function extractDefaultChatIds(community: UserCommunity): number[] {
  const raw = community as unknown as Record<string, unknown>;
  const ids: number[] = [];

  if (Array.isArray(raw.target_chat_ids)) {
    for (const v of raw.target_chat_ids) {
      const num = typeof v === "number" ? v : Number(v);
      if (Number.isSafeInteger(num) && num !== 0 && !ids.includes(num)) {
        ids.push(num);
      }
    }
  }

  const singleChat = raw.chat_id ?? raw.telegram_chat_id ?? raw.tg_chat_id;
  if (singleChat != null) {
    const num = typeof singleChat === "number" ? singleChat : Number(singleChat);
    if (Number.isSafeInteger(num) && num !== 0 && !ids.includes(num)) {
      ids.push(num);
    }
  }

  return ids;
}

export const ManagementAnnouncementsPage: React.FC<ManagementAnnouncementsPageProps> = ({
  community,
  venues,
  games = [],
  onCreateAnnouncement,
  onBack,
}) => {
  const communityId = String(community.id);
  const venueOptions = useMemo(
    () => extractVenuesFromCommunity(community, venues),
    [community, venues],
  );
  const defaultChatIds = useMemo(() => extractDefaultChatIds(community), [community]);

  const [venueId, setVenueId] = useState<string>(() => venueOptions[0]?.id ?? "");
  const [gameId, setGameId] = useState<string>(() => games[0]?.id ?? "");
  const [title, setTitle] = useState<string>("");
  const [body, setBody] = useState<string>("");
  const [publishMode, setPublishMode] = useState<AnnouncementPublishMode>("immediate");
  const [publishAtLocal, setPublishAtLocal] = useState<string>("");
  const [chatIdsInput, setChatIdsInput] = useState<string>(() =>
    defaultChatIds.join(", "),
  );

  const [submitting, setSubmitting] = useState<boolean>(false);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);
  const [lastPayload, setLastPayload] = useState<CreateAnnouncementPayload | null>(null);

  const parseTargetChatIds = (rawInput: string): { ids: number[]; invalidToken: string | null } => {
    const parts = rawInput
      .split(/[\s,;]+/)
      .map((part) => part.trim())
      .filter(Boolean);

    const ids: number[] = [];
    for (const token of parts) {
      if (!/^-?\d+$/.test(token)) {
        return { ids: [], invalidToken: token };
      }
      const parsed = Number(token);
      if (!Number.isSafeInteger(parsed) || parsed === 0) {
        return { ids: [], invalidToken: token };
      }
      if (!ids.includes(parsed)) {
        ids.push(parsed);
      }
    }

    return { ids, invalidToken: null };
  };

  const handleSubmit = async (e: React.FormEvent<HTMLFormElement>) => {
    e.preventDefault();
    setErrorMessage(null);

    const trimmedTitle = title.trim();
    const trimmedBody = body.trim();

    if (!trimmedTitle) {
      setErrorMessage("Укажите заголовок анонса.");
      return;
    }

    if (!trimmedBody) {
      setErrorMessage("Заполните текст анонса.");
      return;
    }

    if (venueOptions.length > 0 && !venueId) {
      setErrorMessage("Выберите площадку группы.");
      return;
    }

    let publishAtIso: string | null = null;
    if (publishMode === "scheduled") {
      if (!publishAtLocal) {
        setErrorMessage("Укажите дату и время публикации для отложенного анонса.");
        return;
      }
      const parsedDate = new Date(publishAtLocal);
      if (Number.isNaN(parsedDate.getTime())) {
        setErrorMessage("Некорректная дата публикации.");
        return;
      }
      publishAtIso = parsedDate.toISOString();
    }

    const { ids: targetChatIds, invalidToken } = parseTargetChatIds(chatIdsInput);
    if (invalidToken) {
      setErrorMessage(`Некорректный ID чата: «${invalidToken}». Используйте целые числа (bigint).`);
      return;
    }

    const selectedVenue = venueOptions.find((v) => v.id === venueId) ?? null;
    const composedBody = selectedVenue
      ? `${trimmedBody}\n\nПлощадка: ${selectedVenue.name}${selectedVenue.address ? ` (${selectedVenue.address})` : ""}`
      : trimmedBody;

    const payload: CreateAnnouncementPayload = {
      community_id: communityId,
      game_id: gameId || null,
      venue_id: venueId || null,
      title: trimmedTitle,
      body: composedBody,
      publish_mode: publishMode,
      publish_at: publishAtIso,
      target_chat_ids: targetChatIds,
    };

    try {
      setSubmitting(true);
      if (onCreateAnnouncement) {
        await onCreateAnnouncement(payload);
      }
      setLastPayload(payload);
      setTitle("");
      setBody("");
      if (publishMode === "scheduled") {
        setPublishAtLocal("");
      }
    } catch (err) {
      const msg = err instanceof Error ? err.message : "Не удалось создать анонс.";
      setErrorMessage(msg);
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <SubScreen title="Анонсы" onBack={onBack}>
      <p className="text-body-secondary mb-3">
        Управление анонсами для группы «{community.title}».
      </p>

      <form onSubmit={handleSubmit} className="card border-0 shadow-sm p-3 mb-3" noValidate>
        <h6 className="mb-3">Новый анонс</h6>

        {errorMessage && (
          <div className="alert alert-danger py-2 px-3 mb-3" role="alert">
            {errorMessage}
          </div>
        )}

        {lastPayload && !errorMessage && (
          <div className="alert alert-success py-2 px-3 mb-3" role="status">
            Анонс «{lastPayload.title}» подготовлен для сообщества <code>{lastPayload.community_id}</code>.
          </div>
        )}

        <div className="mb-3">
          <label htmlFor="announcement-venue" className="form-label">
            Площадка
          </label>
          <select
            id="announcement-venue"
            className="form-select"
            value={venueId}
            onChange={(e) => setVenueId(e.target.value)}
            disabled={submitting || venueOptions.length === 0}
          >
            {venueOptions.length === 0 ? (
              <option value="">Площадки группы не найдены</option>
            ) : (
              venueOptions.map((venue) => (
                <option key={venue.id} value={venue.id}>
                  {venue.name}
                  {venue.address ? ` — ${venue.address}` : ""}
                </option>
              ))
            )}
          </select>
        </div>

        {games.length > 0 && (
          <div className="mb-3">
            <label htmlFor="announcement-game" className="form-label">
              Игра (опционально)
            </label>
            <select
              id="announcement-game"
              className="form-select"
              value={gameId}
              onChange={(e) => setGameId(e.target.value)}
              disabled={submitting}
            >
              <option value="">Без привязки к игре</option>
              {games.map((g) => (
                <option key={g.id} value={g.id}>
                  {g.title}
                </option>
              ))}
            </select>
          </div>
        )}

        <div className="mb-3">
          <label htmlFor="announcement-title" className="form-label">
            Заголовок
          </label>
          <input
            id="announcement-title"
            type="text"
            className="form-control"
            placeholder="Например: Вечерний сет 4+2"
            value={title}
            onChange={(e) => setTitle(e.target.value)}
            maxLength={160}
            disabled={submitting}
          />
        </div>

        <div className="mb-3">
          <label htmlFor="announcement-body" className="form-label">
            Текст анонса
          </label>
          <textarea
            id="announcement-body"
            className="form-control"
            rows={4}
            placeholder="Время сбора, формат, взнос, правила..."
            value={body}
            onChange={(e) => setBody(e.target.value)}
            disabled={submitting}
          />
        </div>

        <div className="row g-3 mb-3">
          <div className="col-12 col-sm-6">
            <label htmlFor="announcement-publish-mode" className="form-label">
              Режим публикации
            </label>
            <select
              id="announcement-publish-mode"
              className="form-select"
              value={publishMode}
              onChange={(e) =>
                setPublishMode(e.target.value as AnnouncementPublishMode)
              }
              disabled={submitting}
            >
              <option value="immediate">Опубликовать сразу</option>
              <option value="scheduled">По расписанию</option>
            </select>
          </div>

          {publishMode === "scheduled" && (
            <div className="col-12 col-sm-6">
              <label htmlFor="announcement-publish-at" className="form-label">
                Дата и время публикации
              </label>
              <input
                id="announcement-publish-at"
                type="datetime-local"
                className="form-control"
                value={publishAtLocal}
                onChange={(e) => setPublishAtLocal(e.target.value)}
                disabled={submitting}
              />
            </div>
          )}
        </div>

        <div className="mb-3">
          <label htmlFor="announcement-target-chats" className="form-label">
            Целевые чаты (`target_chat_ids`)
          </label>
          <input
            id="announcement-target-chats"
            type="text"
            className="form-control"
            placeholder="-1001234567890, -1009876543210"
            value={chatIdsInput}
            onChange={(e) => setChatIdsInput(e.target.value)}
            disabled={submitting}
          />
          <div className="form-text">
            Укажите ID чатов через запятую или пробел (оставьте пустым, если чаты подставляет бэкенд).
          </div>
        </div>

        <div className="d-flex justify-content-end gap-2">
          <button
            type="submit"
            className="btn btn-primary"
            disabled={submitting}
          >
            {submitting ? "Сохранение..." : "Создать анонс"}
          </button>
        </div>
      </form>
    </SubScreen>
  );
};