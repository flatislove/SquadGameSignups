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

interface MenuItemConfig {
  section: MenuSection;
  label: string;
  icon: string;
  badgeText?: string;
  managerOnly?: boolean;
}

const MENU_ITEMS: MenuItemConfig[] = [
  {
    section: "game",
    label: "Игра",
    icon: "🏐",
    badgeText: "Live",
  },
  {
    section: "signup",
    label: "Запись",
    icon: "📝",
  },
  {
    section: "reports",
    label: "Отчёты",
    icon: "📊",
  },
  {
    section: "management",
    label: "Управление",
    icon: "👥",
    managerOnly: true,
  },
  {
    section: "settings",
    label: "Настройки",
    icon: "⚙️",
    managerOnly: true,
  },
];

export const MenuPage: React.FC<MenuPageProps> = ({
  community,
  onBack,
  onSelectSection,
}) => {
  const isManager = isManagerRole(community.role);
  const visibleItems = MENU_ITEMS.filter((item) => !item.managerOnly || isManager);

  return (
    <SubScreen title={`Меню — ${community.title}`} onBack={onBack}>
      <div data-bs-theme="dark" className="bg-dark text-light rounded-3 p-2">
        <div className="bg-body-tertiary border border-secondary-subtle rounded-3 p-3 d-grid gap-2">
          {visibleItems.map((item) => (
            <button
              key={item.section}
              type="button"
              className="btn btn-warning text-dark fw-semibold text-start py-2 px-3 d-flex justify-content-between align-items-center gap-2"
              onClick={() => onSelectSection(item.section)}
            >
              <span className="d-flex align-items-center gap-2 text-truncate">
                <span aria-hidden="true">{item.icon}</span>
                <span className="text-truncate">{item.label}</span>
              </span>

              <span className="d-flex align-items-center gap-2 flex-shrink-0">
                {item.badgeText && (
                  <span className="badge text-bg-dark text-warning border border-warning">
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
