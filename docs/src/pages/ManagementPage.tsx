import React, { useEffect, useState } from "react";
import type { UserCommunity } from "../features/communities/communities.api";
import { isManagerRole } from "../shared/community-role";
import { SubScreen } from "../components/SubScreen";
import {
  ensureSessionToken,
  getSessionToken,
} from "../features/auth/session-store";
import { ManagementGamesPage } from "./management/ManagementGamesPage";
import { ManagementGameDetailsPage } from "./management/ManagementGameDetailsPage";
import { ManagementAnnouncementsPage } from "./management/ManagementAnnouncementsPage";
import { ManagementSettingsPage } from "./management/ManagementSettingsPage";
import { ManagementSignupDetailsPage } from "./management/ManagementSignupDetailsPage";
import { SettingsPage } from "./SettingsPage";
import { SignupGamesList } from "./signup/SignupGamesList";
import {
  DARK_INK_COLOR,
  PRIMARY_BTN_STYLE,
  ensureRussoOneFontLoaded,
} from "./live_match/matchPage.types";

type ManagementSection =
  | "games"
  | "announcements"
  | "signup"
  | "deposits"
  | "data"
  | "settings"
  | "gameDetails";

interface ManagementPageProps {
  community: UserCommunity;
  token?: string | null;
  apiBaseUrl?: string;
  onBack: () => void;
}

type ManagementIconName =
  | "games"
  | "announcements"
  | "signup"
  | "deposits"
  | "data"
  | "settings";

interface ManagementMenuItem {
  section: Exclude<ManagementSection, "gameDetails">;
  label: string;
  icon: ManagementIconName;
}

interface PendingDepositItem {
  id: string;
  player_id: string;
  player_name?: string | null;
  amount: number | string;
  txn_type: string;
  status: string;
  receipt_number?: string | null;
  notes?: string | null;
  created_at?: string;
}

const MANAGEMENT_MENU_ITEMS: ManagementMenuItem[] = [
  { section: "games", label: "Игры", icon: "games" },
  { section: "announcements", label: "Анонсы", icon: "announcements" },
  { section: "signup", label: "Запись", icon: "signup" },
  { section: "deposits", label: "Депозиты", icon: "deposits" },
  { section: "data", label: "Данные", icon: "data" },
  { section: "settings", label: "Настройки", icon: "settings" },
];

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

const ManagementIcon: React.FC<{ name: ManagementIconName }> = ({ name }) => {
  const iconProps: React.SVGProps<SVGSVGElement> = {
    width: 20,
    height: 20,
    viewBox: "0 0 24 24",
    fill: "none",
    stroke: "currentColor",
    strokeWidth: 2.8,
    strokeLinecap: "round",
    strokeLinejoin: "round" as const,
    className: "flex-shrink-0",
    style: { color: DARK_INK_COLOR },
    "aria-hidden": true,
  };

  switch (name) {
    case "games":
      return (
        <svg {...iconProps}>
          <circle cx="12" cy="12" r="10" />
          <path d="M12 2a10 10 0 0 0 0 20" />
          <path d="M2.5 9c5.5 1 9.5 5 10.5 10.5" />
          <path d="M9 2.5c1 5.5 5 9.5 10.5 10.5" />
        </svg>
      );
    case "announcements":
      return (
        <svg {...iconProps}>
          <path d="M3 11l18-5v12L3 14v-3z" />
          <path d="M11.6 16.8a3 3 0 1 1-5.8-1.6" />
        </svg>
      );
    case "signup":
      return (
        <svg {...iconProps}>
          <path d="M14 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V8z" />
          <polyline points="14 2 14 8 20 8" />
          <line x1="8" y1="13" x2="16" y2="13" />
          <line x1="8" y1="17" x2="13" y2="17" />
        </svg>
      );
    case "deposits":
      return (
        <svg {...iconProps}>
          <rect x="2" y="5" width="20" height="14" rx="2" />
          <line x1="2" y1="10" x2="22" y2="10" />
        </svg>
      );
    case "data":
      return (
        <svg {...iconProps}>
          <ellipse cx="12" cy="5" rx="9" ry="3" />
          <path d="M3 5v14c0 1.66 4.03 3 9 3s9-1.34 9-3V5" />
          <path d="M3 12c0 1.66 4.03 3 9 3s9-1.34 9-3" />
        </svg>
      );
    case "settings":
      return (
        <svg {...iconProps}>
          <circle cx="12" cy="12" r="3" />
          <path d="M19.4 15a1.65 1.65 0 0 0 .33 1.82l.06.06a2 2 0 1 1-2.83 2.83l-.06-.06a1.65 1.65 0 0 0-1.82-.33 1.65 1.65 0 0 0-1 1.51V21a2 2 0 0 1-4 0v-.09A1.65 1.65 0 0 0 9 19.4a1.65 1.65 0 0 0-1.82.33l-.06.06a2 2 0 1 1-2.83-2.83l-.06-.06a1.65 1.65 0 0 0 .33-1.82 1.65 1.65 0 0 0-1.51-1H3a2 2 0 0 1 0-4h.09A1.65 1.65 0 0 0 4.6 9a1.65 1.65 0 0 0-.33-1.82l-.06-.06a2 2 0 1 1 2.83-2.83l-.06.06a1.65 1.65 0 0 0 1.82-.33H9a1.65 1.65 0 0 0 1-1.51V3a2 2 0 0 1 4 0v.09a1.65 1.65 0 0 0 1 1.51 1.65 1.65 0 0 0 1.82-.33l.06-.06a2 2 0 1 1 2.83 2.83l-.06.06a1.65 1.65 0 0 0-.33 1.82V9a1.65 1.65 0 0 0 1.51 1H21a2 2 0 0 1 0 4h-.09a1.65 1.65 0 0 0-1.51 1z" />
        </svg>
      );
  }
};

function resolveAuthToken(explicitToken?: string | null): string {
  if (explicitToken && explicitToken.trim()) {
    return explicitToken.trim();
  }

  const sessionToken = getSessionToken();
  if (sessionToken && sessionToken.trim()) {
    return sessionToken.trim();
  }

  for (const storage of [window.sessionStorage, window.localStorage]) {
    for (const key of [
      "squad_session_token",
      "auth_token",
      "access_token",
      "token",
      "initData",
    ]) {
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

function buildAuthHeaders(token: string): Record<string, string> {
  const headers: Record<string, string> = {
    "Content-Type": "application/json",
  };
  if (!token) {
    return headers;
  }
  if (token.includes("hash=") && token.includes("auth_date=")) {
    headers["X-Telegram-Init-Data"] = token;
  } else {
    headers.Authorization = `Bearer ${token}`;
  }
  return headers;
}

const ManagementDepositsPanel: React.FC<{
  communityId: string;
  token: string;
  apiBaseUrl?: string;
}> = ({ communityId, token, apiBaseUrl }) => {
  const [items, setItems] = useState<PendingDepositItem[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [busyId, setBusyId] = useState<string | null>(null);

  const baseUrl = (apiBaseUrl || "").replace(/\/+$/, "");

  const getEffectiveToken = async (): Promise<string> => {
    const ensured = await ensureSessionToken(token || null);
    if (ensured && ensured.trim()) {
      return ensured.trim();
    }
    return resolveAuthToken(token);
  };

  const loadPending = async () => {
    setLoading(true);
    setError(null);
    try {
      const effectiveToken = await getEffectiveToken();
      const res = await fetch(
        `${baseUrl}/api/finance/communities/${communityId}/deposits/pending`,
        { headers: buildAuthHeaders(effectiveToken) },
      );
      if (!res.ok) {
        const data = (await res.json().catch(() => null)) as { detail?: string } | null;
        throw new Error(data?.detail || "Не удалось загрузить заявки на депозит");
      }
      const data = (await res.json()) as PendingDepositItem[];
      setItems(Array.isArray(data) ? data : []);
    } catch (err: unknown) {
      setError(err instanceof Error ? err.message : "Ошибка загрузки");
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    void loadPending();
  }, [communityId, token, baseUrl]);

  const handleReview = async (txnId: string, approve: boolean) => {
    if (busyId) return;
    setBusyId(txnId);
    setError(null);
    try {
      const effectiveToken = await getEffectiveToken();
      const res = await fetch(
        `${baseUrl}/api/finance/communities/${communityId}/deposits/${txnId}/review`,
        {
          method: "POST",
          headers: buildAuthHeaders(effectiveToken),
          body: JSON.stringify({ approve }),
        },
      );
      if (!res.ok) {
        const data = (await res.json().catch(() => null)) as { detail?: string } | null;
        throw new Error(data?.detail || "Не удалось обработать заявку");
      }
      setItems((prev) => prev.filter((row) => row.id !== txnId));
    } catch (err: unknown) {
      setError(err instanceof Error ? err.message : "Ошибка обработки");
    } finally {
      setBusyId(null);
    }
  };

  return (
    <div
      data-bs-theme="dark"
      className="card bg-body-tertiary border border-secondary-subtle text-light rounded-3"
    >
      <div className="card-body p-3 d-flex flex-column gap-2">
        <div className="d-flex align-items-center justify-content-between">
          <div className="small text-uppercase fw-semibold">
            Заявки на пополнение депозита
          </div>
          <button
            type="button"
            className="btn btn-sm btn-outline-secondary"
            disabled={loading || busyId !== null}
            onClick={() => void loadPending()}
          >
            Обновить
          </button>
        </div>

        {error && <div className="alert alert-danger py-1 px-2 small mb-0">{error}</div>}

        {loading ? (
          <div className="text-body-secondary small py-2">Загрузка...</div>
        ) : items.length === 0 ? (
          <div className="text-body-secondary small py-2">
            Нет заявок, ожидающих проверки.
          </div>
        ) : (
          <div className="d-flex flex-column gap-2">
            {items.map((item) => (
              <div
                key={item.id}
                className="border border-secondary rounded-3 p-2 bg-dark d-flex flex-column gap-2"
              >
                <div className="d-flex justify-content-between align-items-start gap-2 small">
                  <div>
                    <div className="fw-semibold">
                      {item.player_name || item.player_id}
                    </div>
                    <div className="text-body-secondary">
                      Сумма: <span className="text-light fw-semibold">{item.amount}</span>
                      {item.receipt_number ? ` · № ${item.receipt_number}` : ""}
                    </div>
                  </div>
                  <span className="badge text-bg-warning text-dark">На проверке</span>
                </div>
                <div className="d-flex gap-2">
                  <button
                    type="button"
                    className="btn btn-success btn-sm flex-fill"
                    disabled={busyId !== null}
                    onClick={() => void handleReview(item.id, true)}
                  >
                    Одобрить
                  </button>
                  <button
                    type="button"
                    className="btn btn-outline-danger btn-sm flex-fill"
                    disabled={busyId !== null}
                    onClick={() => void handleReview(item.id, false)}
                  >
                    Отклонить
                  </button>
                </div>
              </div>
            ))}
          </div>
        )}
      </div>
    </div>
  );
};

export const ManagementPage: React.FC<ManagementPageProps> = ({
  community,
  token,
  apiBaseUrl,
  onBack,
}) => {
  const [section, setSection] = useState<ManagementSection | null>(null);
  const [selectedGameId, setSelectedGameId] = useState<string | null>(null);
  const resolvedToken = resolveAuthToken(token);
  const communityId = String(community.id);
  const isManager = isManagerRole(community.role);

  useEffect(() => {
    ensureRussoOneFontLoaded();
  }, []);

  useEffect(() => {
    setSection(null);
    setSelectedGameId(null);
  }, [communityId]);

  if (!isManager) {
    return (
      <SubScreen title="Управление" onBack={onBack}>
        <div
          data-bs-theme="dark"
          className="card bg-body-tertiary border border-secondary-subtle text-light rounded-3"
        >
          <div className="card-body p-3">
            <div
              className="alert alert-warning py-2 px-3 small mb-0"
              role="alert"
            >
              Раздел «Управление» доступен только организаторам и администраторам
              сообщества.
            </div>
          </div>
        </div>
      </SubScreen>
    );
  }

  const openSection = (nextSection: ManagementSection) => {
    if (nextSection === "signup" || nextSection === "games") {
      setSelectedGameId(null);
    }
    setSection(nextSection);
  };

  if (section === "games") {
    return (
      <ManagementGamesPage
        community={community}
        token={resolvedToken}
        apiBaseUrl={apiBaseUrl}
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
        token={resolvedToken}
        apiBaseUrl={apiBaseUrl}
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
        apiBaseUrl={apiBaseUrl}
        onBack={() => setSection(null)}
      />
    );
  }
  if (section === "signup") {
    if (selectedGameId) {
      return (
        <SubScreen title={null} onBack={() => setSelectedGameId(null)}>
          <ManagementSignupDetailsPage
            community={community}
            apiBaseUrl={apiBaseUrl}
            gameId={selectedGameId}
            token={resolvedToken}
            onBack={() => setSelectedGameId(null)}
          />
        </SubScreen>
      );
    }

    return (
      <SubScreen title="Запись" onBack={() => setSection(null)}>
        <div data-bs-theme="dark" className="text-light">
          <SignupGamesList
            apiBaseUrl={apiBaseUrl}
            communityId={communityId}
            token={resolvedToken}
            managementMode={true}
            onSelectGame={(gameId) => setSelectedGameId(gameId)}
          />
        </div>
      </SubScreen>
    );
  }
  if (section === "deposits") {
    return (
      <SubScreen title="Депозиты" onBack={() => setSection(null)}>
        <ManagementDepositsPanel
          communityId={communityId}
          token={resolvedToken}
          apiBaseUrl={apiBaseUrl}
        />
      </SubScreen>
    );
  }
  if (section === "data") {
    return (
      <SettingsPage
        community={community}
        apiBaseUrl={apiBaseUrl}
        onBack={() => setSection(null)}
      />
    );
  }
  if (section === "settings") {
    return (
      <ManagementSettingsPage
        community={community}
        token={resolvedToken}
        apiBaseUrl={apiBaseUrl}
        onBack={() => setSection(null)}
      />
    );
  }

  return (
    <SubScreen title="Управление" onBack={onBack}>
      <div
        data-bs-theme="dark"
        className="card bg-body-tertiary border border-secondary-subtle text-light rounded-3"
      >
        <div className="card-body p-3">
          <div className="bg-dark border border-secondary rounded-3 p-3 d-grid gap-3">
            {MANAGEMENT_MENU_ITEMS.map((item) => (
              <button
                key={item.section}
                type="button"
                className="btn w-100 py-2 px-3 text-uppercase text-start d-flex justify-content-between align-items-center gap-2"
                style={{
                  ...PRIMARY_BTN_STYLE,
                  minHeight: "48px",
                  paddingTop: "0.6rem",
                  paddingBottom: "0.6rem",
                }}
                onClick={() => openSection(item.section)}
              >
                <span className="d-flex align-items-center gap-2 text-truncate">
                  <ManagementIcon name={item.icon} />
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

export default ManagementPage;
