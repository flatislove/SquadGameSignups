import React, { useEffect, useState } from "react";
import type { UserCommunity } from "../features/communities/communities.api";
import { isManagerRole } from "../shared/community-role";
import { SubScreen } from "../components/SubScreen";
import { SettingsParticipantsPage } from "./settings/SettingsParticipantsPage";
import { SettingsVenuesPage } from "./settings/SettingsVenuesPage";
import { SettingsDataPage } from "./settings/SettingsDataPage";
import { SettingsActivityPage } from "./settings/SettingsActivityPage";
import {
  ACCENT_COLOR,
  DARK_INK_COLOR,
  PRIMARY_BTN_STYLE,
  ensureRussoOneFontLoaded,
} from "./live_match/matchPage.types";

type SettingsSection =
  | "participants"
  | "venues"
  | "activities"
  | "data"
  | "scoreboard";

interface SettingsPageProps {
  community: UserCommunity;
  apiBaseUrl?: string;
  onBack: () => void;
}

interface SignupAndScoreboardSettings {
  memberPriorityEnabled: boolean;
  memberPriorityWindowHours: number;
  signupDeadlineHours: number;
  scoreboardEnabled: boolean;
  scoreboardEndpoint: string;
  scoreboardDeviceId: string;
}

const DEFAULT_SETTINGS: SignupAndScoreboardSettings = {
  memberPriorityEnabled: true,
  memberPriorityWindowHours: 24,
  signupDeadlineHours: 2,
  scoreboardEnabled: false,
  scoreboardEndpoint: "",
  scoreboardDeviceId: "",
};

function getSettingsStorageKey(communityId: string): string {
  return `community_settings_${communityId}`;
}

function loadSettings(communityId: string): SignupAndScoreboardSettings {
  if (typeof window === "undefined") {
    return { ...DEFAULT_SETTINGS };
  }
  try {
    const raw = window.localStorage.getItem(getSettingsStorageKey(communityId));
    if (!raw) return { ...DEFAULT_SETTINGS };
    const parsed = JSON.parse(raw) as Partial<SignupAndScoreboardSettings>;
    return {
      memberPriorityEnabled:
        typeof parsed.memberPriorityEnabled === "boolean"
          ? parsed.memberPriorityEnabled
          : DEFAULT_SETTINGS.memberPriorityEnabled,
      memberPriorityWindowHours:
        typeof parsed.memberPriorityWindowHours === "number" &&
        Number.isFinite(parsed.memberPriorityWindowHours)
          ? parsed.memberPriorityWindowHours
          : DEFAULT_SETTINGS.memberPriorityWindowHours,
      signupDeadlineHours:
        typeof parsed.signupDeadlineHours === "number" &&
        Number.isFinite(parsed.signupDeadlineHours)
          ? parsed.signupDeadlineHours
          : DEFAULT_SETTINGS.signupDeadlineHours,
      scoreboardEnabled:
        typeof parsed.scoreboardEnabled === "boolean"
          ? parsed.scoreboardEnabled
          : DEFAULT_SETTINGS.scoreboardEnabled,
      scoreboardEndpoint:
        typeof parsed.scoreboardEndpoint === "string"
          ? parsed.scoreboardEndpoint
          : DEFAULT_SETTINGS.scoreboardEndpoint,
      scoreboardDeviceId:
        typeof parsed.scoreboardDeviceId === "string"
          ? parsed.scoreboardDeviceId
          : DEFAULT_SETTINGS.scoreboardDeviceId,
    };
  } catch {
    return { ...DEFAULT_SETTINGS };
  }
}

function saveSettings(
  communityId: string,
  next: SignupAndScoreboardSettings,
): void {
  if (typeof window === "undefined") return;
  try {
    window.localStorage.setItem(
      getSettingsStorageKey(communityId),
      JSON.stringify(next),
    );
  } catch {
    // Игнорируем ошибки доступа к хранилищу
  }
}

const ParticipantsIcon: React.FC = () => (
  <svg
    width="20"
    height="20"
    viewBox="0 0 24 24"
    fill="none"
    stroke="currentColor"
    strokeWidth="2.6"
    strokeLinecap="round"
    strokeLinejoin="round"
    className="flex-shrink-0"
    style={{ color: DARK_INK_COLOR }}
    aria-hidden="true"
  >
    <path d="M17 21v-2a4 4 0 0 0-4-4H5a4 4 0 0 0-4 4v2" />
    <circle cx="9" cy="7" r="4" />
    <path d="M23 21v-2a4 4 0 0 0-3-3.87" />
    <path d="M16 3.13a4 4 0 0 1 0 7.75" />
  </svg>
);

const VenuesIcon: React.FC = () => (
  <svg
    width="20"
    height="20"
    viewBox="0 0 24 24"
    fill="none"
    stroke="currentColor"
    strokeWidth="2.6"
    strokeLinecap="round"
    strokeLinejoin="round"
    className="flex-shrink-0"
    style={{ color: DARK_INK_COLOR }}
    aria-hidden="true"
  >
    <path d="M21 10c0 7-9 13-9 13s-9-6-9-13a9 9 0 0 1 18 0z" />
    <circle cx="12" cy="10" r="3" />
  </svg>
);

const ActivitiesIcon: React.FC = () => (
  <svg
    width="20"
    height="20"
    viewBox="0 0 24 24"
    fill="none"
    stroke="currentColor"
    strokeWidth="2.6"
    strokeLinecap="round"
    strokeLinejoin="round"
    className="flex-shrink-0"
    style={{ color: DARK_INK_COLOR }}
    aria-hidden="true"
  >
    <polygon points="13 2 3 14 12 14 11 22 21 10 12 10 13 2" />
  </svg>
);

const PresetsIcon: React.FC = () => (
  <svg
    width="20"
    height="20"
    viewBox="0 0 24 24"
    fill="none"
    stroke="currentColor"
    strokeWidth="2.6"
    strokeLinecap="round"
    strokeLinejoin="round"
    className="flex-shrink-0"
    style={{ color: DARK_INK_COLOR }}
    aria-hidden="true"
  >
    <circle cx="12" cy="12" r="3" />
    <path d="M19.4 15a1.65 1.65 0 0 0 .33 1.82l.06.06a2 2 0 1 1-2.83 2.83l-.06-.06a1.65 1.65 0 0 0-1.82-.33 1.65 1.65 0 0 0-1 1.51V21a2 2 0 0 1-4 0v-.09A1.65 1.65 0 0 0 9 19.4a1.65 1.65 0 0 0-1.82.33l-.06.06a2 2 0 1 1-2.83-2.83l-.06-.06a1.65 1.65 0 0 0 .33-1.82 1.65 1.65 0 0 0-1.51-1H3a2 2 0 0 1 0-4h.09A1.65 1.65 0 0 0 4.6 9a1.65 1.65 0 0 0-.33-1.82l-.06-.06a2 2 0 1 1 2.83-2.83l-.06-.06a1.65 1.65 0 0 0 1.82.33H9a1.65 1.65 0 0 0 1-1.51V3a2 2 0 0 1 4 0v.09a1.65 1.65 0 0 0 1 1.51 1.65 1.65 0 0 0 1.82-.33l.06-.06a2 2 0 1 1 2.83 2.83l-.06.06a1.65 1.65 0 0 0-.33 1.82V9a1.65 1.65 0 0 0 1.51 1H21a2 2 0 0 1 0 4h-.09a1.65 1.65 0 0 0-1.51 1z" />
  </svg>
);

const ScoreboardIcon: React.FC = () => (
  <svg
    width="20"
    height="20"
    viewBox="0 0 24 24"
    fill="none"
    stroke="currentColor"
    strokeWidth="2.6"
    strokeLinecap="round"
    strokeLinejoin="round"
    className="flex-shrink-0"
    style={{ color: DARK_INK_COLOR }}
    aria-hidden="true"
  >
    <rect x="2" y="5" width="20" height="14" rx="2" />
    <line x1="8" y1="10" x2="8" y2="14" />
    <line x1="16" y1="10" x2="16" y2="14" />
    <line x1="12" y1="9" x2="12" y2="15" />
  </svg>
);

const ChevronRightIcon: React.FC = () => (
  <svg
    width="18"
    height="18"
    viewBox="0 0 24 24"
    fill="none"
    stroke="currentColor"
    strokeWidth="2.8"
    strokeLinecap="round"
    strokeLinejoin="round"
    className="flex-shrink-0"
    style={{ color: DARK_INK_COLOR }}
    aria-hidden="true"
  >
    <polyline points="9 18 15 12 9 6" />
  </svg>
);

interface ScoreboardConnectionPageProps {
  community: UserCommunity;
  settings: SignupAndScoreboardSettings;
  onChangeSettings: (patch: Partial<SignupAndScoreboardSettings>) => void;
  onBack: () => void;
}

const ScoreboardConnectionPage: React.FC<ScoreboardConnectionPageProps> = ({
  community,
  settings,
  onChangeSettings,
  onBack,
}) => {
  const [endpointDraft, setEndpointDraft] = useState(settings.scoreboardEndpoint);
  const [deviceIdDraft, setDeviceIdDraft] = useState(settings.scoreboardDeviceId);
  const [savedNotice, setSavedNotice] = useState(false);

  useEffect(() => {
    setEndpointDraft(settings.scoreboardEndpoint);
    setDeviceIdDraft(settings.scoreboardDeviceId);
  }, [settings.scoreboardDeviceId, settings.scoreboardEndpoint]);

  const handleSave = (e: React.FormEvent) => {
    e.preventDefault();
    onChangeSettings({
      scoreboardEndpoint: endpointDraft.trim(),
      scoreboardDeviceId: deviceIdDraft.trim(),
    });
    setSavedNotice(true);
    window.setTimeout(() => setSavedNotice(false), 2000);
  };

  return (
    <SubScreen title="Подключение табло" onBack={onBack}>
      <div
        data-bs-theme="dark"
        className="card bg-body-tertiary border border-secondary-subtle text-light rounded-3"
      >
        <form onSubmit={handleSave} className="card-body p-3 d-grid gap-3">
          <div className="small text-body-secondary">
            Сообщество: <span className="text-light">{community.title}</span>
          </div>

          <div>
            <label htmlFor="scoreboardDeviceId" className="form-label small">
              ID устройства / табло
            </label>
            <input
              id="scoreboardDeviceId"
              type="text"
              className="form-control bg-dark text-light border-secondary"
              placeholder="Например: esp32-court-1"
              value={deviceIdDraft}
              onChange={(e) => setDeviceIdDraft(e.target.value)}
            />
          </div>

          <div>
            <label htmlFor="scoreboardEndpoint" className="form-label small">
              Адрес / URL подключения табло
            </label>
            <input
              id="scoreboardEndpoint"
              type="text"
              className="form-control bg-dark text-light border-secondary"
              placeholder="wss://... или http://..."
              value={endpointDraft}
              onChange={(e) => setEndpointDraft(e.target.value)}
            />
          </div>

          {savedNotice && (
            <div className="small" style={{ color: ACCENT_COLOR }}>
              Подключение табло сохранено
            </div>
          )}

          <button
            type="submit"
            className="btn w-100 text-uppercase"
            style={PRIMARY_BTN_STYLE}
          >
            Сохранить подключение
          </button>
        </form>
      </div>
    </SubScreen>
  );
};

export const SettingsPage: React.FC<SettingsPageProps> = ({
  community,
  apiBaseUrl,
  onBack,
}) => {
  const [section, setSection] = useState<SettingsSection | null>(null);
  const communityId = String(community.id);
  const isManager = isManagerRole(community.role);

  const [settings, setSettings] = useState<SignupAndScoreboardSettings>(() =>
    loadSettings(communityId),
  );

  useEffect(() => {
    ensureRussoOneFontLoaded();
  }, []);

  useEffect(() => {
    setSection(null);
    setSettings(loadSettings(communityId));
  }, [communityId]);

  const updateSettings = (patch: Partial<SignupAndScoreboardSettings>) => {
    setSettings((prev) => {
      const next = { ...prev, ...patch };
      saveSettings(communityId, next);
      return next;
    });
  };

  if (!isManager) {
    return <SubScreen title="Настройки" onBack={onBack} />;
  }

  if (section === "participants") {
    return (
      <SettingsParticipantsPage
        community={community}
        apiBaseUrl={apiBaseUrl}
        onBack={() => setSection(null)}
      />
    );
  }
  if (section === "venues") {
    return (
      <SettingsVenuesPage
        community={community}
        apiBaseUrl={apiBaseUrl}
        onBack={() => setSection(null)}
      />
    );
  }
  if (section === "activities") {
    return (
      <SettingsActivityPage
        community={community}
        apiBaseUrl={apiBaseUrl}
        onBack={() => setSection(null)}
      />
    );
  }
  if (section === "data") {
    return (
      <SettingsDataPage
        community={community}
        apiBaseUrl={apiBaseUrl}
        onBack={() => setSection(null)}
      />
    );
  }
  if (section === "scoreboard" && settings.scoreboardEnabled) {
    return (
      <ScoreboardConnectionPage
        community={community}
        settings={settings}
        onChangeSettings={updateSettings}
        onBack={() => setSection(null)}
      />
    );
  }

  const sectionItems: Array<{
    key: SettingsSection;
    label: string;
    icon: React.ReactNode;
  }> = [
    { key: "participants", label: "Участники", icon: <ParticipantsIcon /> },
    { key: "venues", label: "Площадки", icon: <VenuesIcon /> },
    { key: "activities", label: "Активности", icon: <ActivitiesIcon /> },
    { key: "data", label: "Предустановки", icon: <PresetsIcon /> },
    ...(settings.scoreboardEnabled
      ? [
          {
            key: "scoreboard" as const,
            label: "Подключение табло",
            icon: <ScoreboardIcon />,
          },
        ]
      : []),
  ];

  return (
    <SubScreen title="Настройки" onBack={onBack}>
      <div
        data-bs-theme="dark"
        className="card bg-body-tertiary border border-secondary-subtle text-light rounded-3"
      >
        <div className="card-body p-3 d-grid gap-3">
          <div className="bg-dark border border-secondary rounded-3 p-3 d-grid gap-3">
            <div className="form-check form-switch m-0 d-flex justify-content-between align-items-center ps-0">
              <label
                htmlFor="memberPrioritySwitch"
                className="form-check-label small fw-medium pe-2"
              >
                Приоритет записи участникам группы
              </label>
              <input
                id="memberPrioritySwitch"
                className="form-check-input ms-0 flex-shrink-0"
                type="checkbox"
                role="switch"
                checked={settings.memberPriorityEnabled}
                onChange={(e) =>
                  updateSettings({ memberPriorityEnabled: e.target.checked })
                }
              />
            </div>

            <div>
              <div className="d-flex justify-content-between align-items-center mb-1">
                <label
                  htmlFor="memberPrioritySlider"
                  className="form-label small mb-0"
                >
                  Окно приоритета участников
                </label>
                <span
                  className="small fw-semibold"
                  style={{
                    color: ACCENT_COLOR,
                    fontVariantNumeric: "tabular-nums",
                  }}
                >
                  {settings.memberPriorityWindowHours} ч
                </span>
              </div>
              <input
                id="memberPrioritySlider"
                type="range"
                className="form-range"
                min={0}
                max={72}
                step={1}
                disabled={!settings.memberPriorityEnabled}
                value={settings.memberPriorityWindowHours}
                onChange={(e) =>
                  updateSettings({
                    memberPriorityWindowHours: Number(e.target.value),
                  })
                }
              />
            </div>

            <div>
              <div className="d-flex justify-content-between align-items-center mb-1">
                <label
                  htmlFor="signupDeadlineSlider"
                  className="form-label small mb-0"
                >
                  Дедлайн записи (до начала игры)
                </label>
                <span
                  className="small fw-semibold"
                  style={{
                    color: ACCENT_COLOR,
                    fontVariantNumeric: "tabular-nums",
                  }}
                >
                  {settings.signupDeadlineHours} ч
                </span>
              </div>
              <input
                id="signupDeadlineSlider"
                type="range"
                className="form-range"
                min={0}
                max={48}
                step={1}
                value={settings.signupDeadlineHours}
                onChange={(e) =>
                  updateSettings({
                    signupDeadlineHours: Number(e.target.value),
                  })
                }
              />
            </div>

            <div className="form-check form-switch m-0 d-flex justify-content-between align-items-center ps-0 pt-1 border-top border-secondary-subtle">
              <label
                htmlFor="scoreboardEnabledSwitch"
                className="form-check-label small fw-medium pe-2"
              >
                Использовать табло
              </label>
              <input
                id="scoreboardEnabledSwitch"
                className="form-check-input ms-0 flex-shrink-0"
                type="checkbox"
                role="switch"
                checked={settings.scoreboardEnabled}
                onChange={(e) => {
                  const enabled = e.target.checked;
                  updateSettings({ scoreboardEnabled: enabled });
                  if (!enabled && section === "scoreboard") {
                    setSection(null);
                  }
                }}
              />
            </div>
          </div>

          <div className="bg-dark border border-secondary rounded-3 p-3 d-grid gap-3">
            {sectionItems.map((item) => (
              <button
                key={item.key}
                type="button"
                className="btn w-100 text-uppercase text-start px-3 d-flex align-items-center justify-content-between gap-2"
                style={{
                  ...PRIMARY_BTN_STYLE,
                  minHeight: "48px",
                  paddingTop: "0.6rem",
                  paddingBottom: "0.6rem",
                }}
                onClick={() => setSection(item.key)}
              >
                <span className="d-flex align-items-center gap-2 text-truncate">
                  {item.icon}
                  <span className="text-truncate">{item.label}</span>
                </span>
                <ChevronRightIcon />
              </button>
            ))}
          </div>
        </div>
      </div>
    </SubScreen>
  );
};
