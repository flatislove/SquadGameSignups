import React, { useState } from "react";
import type { UserCommunity } from "../features/communities/communities.api";
import {
  createAnnouncement,
  type AnnouncementCreateRequest,
} from "../features/announcements/announcements.api";
import { isManagerRole } from "../shared/community-role";
import { SubScreen } from "../components/SubScreen";
import { ManagementGamesPage } from "./management/ManagementGamesPage";
import { ManagementGameDetailsPage } from "./management/ManagementGameDetailsPage";
import {
  ManagementAnnouncementsPage,
  type CreateAnnouncementPayload,
} from "./management/ManagementAnnouncementsPage";
import { ManagementSettingsPage } from "./management/ManagementSettingsPage";
import { SignupGameDetails } from "./signup/SignupGameDetails";
import { SignupGamesList } from "./signup/SignupGamesList";

type ManagementSection = "games" | "announcements" | "signup" | "settings" | "gameDetails";

interface ManagementPageProps {
  community: UserCommunity;
  token?: string;
  onBack: () => void;
}

function resolveAuthToken(explicitToken?: string): string {
  if (explicitToken && explicitToken.trim()) {
    return explicitToken.trim();
  }

  for (const storage of [window.sessionStorage, window.localStorage]) {
    for (const key of ["squad_session_token", "auth_token", "access_token", "token", "initData"]) {
      try {
        const val = storage.getItem(key);
        if (val && val.trim()) {
          return val.trim();
        }
      } catch {
        // Ignore storage access errors
      }
    }
  }

  const tgInitData = (
    window as unknown as {
      Telegram?: { WebApp?: { initData?: string } };
    }
  ).Telegram?.WebApp?.initData;

  if (tgInitData && tgInitData.trim()) {
    return tgInitData.trim();
  }

  return "";
}

export const ManagementPage: React.FC<ManagementPageProps> = ({
  community,
  token,
  onBack,
}) => {
  const [section, setSection] = useState<ManagementSection | null>(null);
  const [selectedGameId, setSelectedGameId] = useState<string | null>(null);
  const resolvedToken = resolveAuthToken(token);
  const communityId = String(community.id);
  const isManager = isManagerRole(community.role);

  if (!isManager) {
    return (
      <SubScreen title="Управление" onBack={onBack}>
        <div data-bs-theme="dark" className="alert alert-warning py-2 px-3 small">
          Раздел «Управление» доступен только организаторам и администраторам сообщества.
        </div>
      </SubScreen>
    );
  }

  const openSection = (nextSection: ManagementSection) => {
    if (nextSection === "signup") {
      setSelectedGameId(null);
    }
    setSection(nextSection);
  };

  const handleCreateAnnouncement = async (
    payload: CreateAnnouncementPayload,
  ): Promise<void> => {
    const authToken = resolveAuthToken(token);
    const derivedTitle = `${payload.game_date} (${payload.start_time}–${payload.end_time})`;
    const derivedBody = [
      `Площадка: ${payload.venue_name ?? payload.venue_id ?? "не указана"}`,
      payload.venue_map_link ? `Карта: ${payload.venue_map_link}` : null,
      `Слотов: ${payload.slots_count}`,
      payload.price !== null ? `Стоимость: ${payload.price}` : null,
      `Организатор: ${payload.organizer}`,
      `Реквизиты: ${payload.payment_details}`,
    ]
      .filter((line): line is string => Boolean(line))
      .join("\n");

    const requestBody: AnnouncementCreateRequest = {
      community_id: communityId,
      title: derivedTitle,
      body: derivedBody,
      venue_id: payload.venue_id,
      game_date: payload.game_date,
      start_time: payload.start_time,
      end_time: payload.end_time,
      slots_count: payload.slots_count,
      price: payload.price,
      organizer: payload.organizer,
      payment_details: payload.payment_details,
      publish_mode: payload.publish_mode,
      publish_at: payload.publish_at,
      target_chat_ids: payload.target_chat_ids,
    };

    await createAnnouncement(requestBody, authToken);
  };

  if (section === "games") {
    return (
      <ManagementGamesPage
        community={community}
        onBack={() => setSection(null)}
        onSelectGame={(gameId) => {
          setSelectedGameId(gameId);
          setSection("gameDetails");
        }}
      />
    );
  }
  if (section === "gameDetails" && selectedGameId) {
    return (
      <ManagementGameDetailsPage
        community={community}
        gameId={selectedGameId}
        onBack={() => {
          setSelectedGameId(null);
          setSection("games");
        }}
      />
    );
  }
  if (section === "announcements") {
    return (
      <ManagementAnnouncementsPage
        community={community}
        token={resolvedToken}
        onCreateAnnouncement={handleCreateAnnouncement}
        onBack={() => setSection(null)}
      />
    );
  }
  if (section === "signup") {
    if (selectedGameId) {
      return (
        <SubScreen
          title={`Запись · ${community.title}`}
          onBack={() => setSelectedGameId(null)}
        >
          <div data-bs-theme="dark">
            <SignupGameDetails
              communityId={communityId}
              gameId={selectedGameId}
              token={resolvedToken}
              isAdmin={isManager}
              onBack={() => setSelectedGameId(null)}
            />
          </div>
        </SubScreen>
      );
    }

    return (
      <SubScreen
        title={`Запись · ${community.title}`}
        onBack={() => setSection(null)}
      >
        <div data-bs-theme="dark">
          <SignupGamesList
            communityId={communityId}
            token={resolvedToken}
            onSelectGame={(gameId) => setSelectedGameId(gameId)}
          />
        </div>
      </SubScreen>
    );
  }
  if (section === "settings") {
    return (
      <ManagementSettingsPage
        community={community}
        onBack={() => setSection(null)}
      />
    );
  }

  return (
    <SubScreen title="Управление" onBack={onBack}>
      <div data-bs-theme="dark" className="d-grid gap-2">
        <button
          type="button"
          className="btn btn-info text-dark fw-semibold text-start py-2 px-3"
          onClick={() => openSection("games")}
        >
          Игры
        </button>
        <button
          type="button"
          className="btn btn-info text-dark fw-semibold text-start py-2 px-3"
          onClick={() => openSection("announcements")}
        >
          Анонсы
        </button>
        <button
          type="button"
          className="btn btn-info text-dark fw-semibold text-start py-2 px-3"
          onClick={() => openSection("signup")}
        >
          Запись
        </button>
        <button
          type="button"
          className="btn btn-info text-dark fw-semibold text-start py-2 px-3"
          onClick={() => openSection("settings")}
        >
          Настройки
        </button>
      </div>
    </SubScreen>
  );
};
