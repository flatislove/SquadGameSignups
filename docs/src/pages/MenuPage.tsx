import React from "react";
import type { UserCommunity } from "../features/communities/communities.api";
import { isManagerRole } from "../shared/community-role";
import { SubScreen } from "../components/SubScreen";

export type MenuSection = "game" | "signup" | "reports" | "management" | "settings";

interface MenuPageProps {
  community: UserCommunity;
  onBack: () => void;
  onSelectSection: (section: MenuSection) => void;
}

type MenuIconName = "game" | "signup" | "reports" | "management" | "settings";

interface MenuItemConfig {
  section: MenuSection;
  label: string;
  icon: MenuIconName;
  badgeText?: string;
  managerOnly?: boolean;
}

const MENU_ITEMS: MenuItemConfig[] = [
  {
    section: "game",
    label: "Игра",
    icon: "game",
    badgeText: "Live",
  },
  {
    section: "signup",
    label: "Запись",
    icon: "signup",
  },
  {
    section: "reports",
    label: "Отчёты",
    icon: "reports",
  },
  {
    section: "management",
    label: "Управление",
    icon: "management",
    managerOnly: true,
  },
  {
    section: "settings",
    label: "Настройки",
    icon: "settings",
    managerOnly: true,
  },
];

const MenuIcon: React.FC<{ name: MenuIconName }> = ({ name }) => {
  const iconClass = "flex-shrink-0";
  const iconStyle: React.CSSProperties = { color: "#343a40" };

  switch (name) {
    case "game":
      return (
        <svg
          width="18"
          height="18"
          viewBox="0 0 24 24"
          fill="none"
          stroke="currentColor"
          strokeWidth="2"
          strokeLinecap="round"
          strokeLinejoin="round"
          className={iconClass}
          style={iconStyle}
          aria-hidden="true"
        >
          <circle cx="12" cy="12" r="10" />
          <path d="M12 2a10 10 0 0 0 0 20" />
          <path d="M2.5 9c5.5 1 9.5 5 10.5 10.5" />
          <path d="M9 2.5c1 5.5 5 9.5 10.5 10.5" />
        </svg>
      );
    case "signup":
      return (
        <svg
          width="18"
          height="18"
          viewBox="0 0 24 24"
          fill="none"
          stroke="currentColor"
          strokeWidth="2"
          strokeLinecap="round"
          strokeLinejoin="round"
          className={iconClass}
          style={iconStyle}
          aria-hidden="true"
        >
          <path d="M14 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V8z" />
          <polyline points="14 2 14 8 20 8" />
          <line x1="8" y1="13" x2="16" y2="13" />
          <line x1="8" y1="17" x2="13" y2="17" />
        </svg>
      );
    case "reports":
      return (
        <svg
          width="18"
          height="18"
          viewBox="0 0 24 24"
          fill="none"
          stroke="currentColor"
          strokeWidth="2"
          strokeLinecap="round"
          strokeLinejoin="round"
          className={iconClass}
          style={iconStyle}
          aria-hidden="true"
        >
          <line x1="18" y1="20" x2="18" y2="10" />
          <line x1="12" y1="20" x2="12" y2="4" />
          <line x1="6" y1="20" x2="6" y2="14" />
        </svg>
      );
    case "management":
      return (
        <svg
          width="18"
          height="18"
          viewBox="0 0 24 24"
          fill="none"
          stroke="currentColor"
          strokeWidth="2"
          strokeLinecap="round"
          strokeLinejoin="round"
          className={iconClass}
          style={iconStyle}
          aria-hidden="true"
        >
          <path d="M17 21v-2a4 4 0 0 0-4-4H5a4 4 0 0 0-4 4v2" />
          <circle cx="9" cy="7" r="4" />
          <path d="M23 21v-2a4 4 0 0 0-3-3.87" />
          <path d="M16 3.13a4 4 0 0 1 0 7.75" />
        </svg>
      );
    case "settings":
      return (
        <svg
          width="18"
          height="18"
          viewBox="0 0 24 24"
          fill="none"
          stroke="currentColor"
          strokeWidth="2"
          strokeLinecap="round"
          strokeLinejoin="round"
          className={iconClass}
          style={iconStyle}
          aria-hidden="true"
        >
          <circle cx="12" cy="12" r="3" />
          <path d="M19.4 15a1.65 1.65 0 0 0 .33 1.82l.06.06a2 2 0 1 1-2.83 2.83l-.06-.06a1.65 1.65 0 0 0-1.82-.33 1.65 1.65 0 0 0-1 1.51V21a2 2 0 0 1-4 0v-.09A1.65 1.65 0 0 0 9 19.4a1.65 1.65 0 0 0-1.82.33l-.06.06a2 2 0 1 1-2.83-2.83l-.06-.06a1.65 1.65 0 0 0 .33-1.82 1.65 1.65 0 0 0-1.51-1H3a2 2 0 0 1 0-4h.09A1.65 1.65 0 0 0 4.6 9a1.65 1.65 0 0 0-.33-1.82l-.06-.06a2 2 0 1 1 2.83-2.83l.06.06a1.65 1.65 0 0 0 1.82.33H9a1.65 1.65 0 0 0 1-1.51V3a2 2 0 0 1 4 0v.09a1.65 1.65 0 0 0 1 1.51 1.65 1.65 0 0 0 1.82-.33l.06-.06a2 2 0 1 1 2.83 2.83l-.06.06a1.65 1.65 0 0 0-.33 1.82V9a1.65 1.65 0 0 0 1.51 1H21a2 2 0 0 1 0 4h-.09a1.65 1.65 0 0 0-1.51 1z" />
        </svg>
      );
  }
};

export const MenuPage: React.FC<MenuPageProps> = ({
  community,
  onBack,
  onSelectSection,
}) => {
  const isManager = isManagerRole(community.role);
  const visibleItems = MENU_ITEMS.filter((item) => !item.managerOnly || isManager);

  return (
    <SubScreen title={`Меню — ${community.title}`} onBack={onBack}>
      <div data-bs-theme="dark" className="bg-body-tertiary border border-secondary-subtle text-light rounded-3 p-2">
        <div className="bg-dark border border-secondary rounded-3 p-3 d-grid gap-2">
          {visibleItems.map((item) => (
            <button
              key={item.section}
              type="button"
              className="btn fw-semibold text-start py-2 px-3 d-flex justify-content-between align-items-center gap-2"
              style={{
                backgroundColor: "#b87400",
                borderColor: "#b87400",
                color: "#1a1d21",
              }}
              onClick={() => onSelectSection(item.section)}
            >
              <span className="d-flex align-items-center gap-2 text-truncate">
                <MenuIcon name={item.icon} />
                <span className="text-truncate">{item.label}</span>
              </span>

              <span className="d-flex align-items-center gap-2 flex-shrink-0">
                {item.badgeText && (
                  <span
                    className="badge text-bg-dark border border-dark"
                    style={{ color: "#b87400" }}
                  >
                    {item.badgeText}
                  </span>
                )}
                <span className="fw-bold" aria-hidden="true">
                  ›
                </span>
              </span>
            </button>
          ))}
        </div>
      </div>
    </SubScreen>
  );
};
