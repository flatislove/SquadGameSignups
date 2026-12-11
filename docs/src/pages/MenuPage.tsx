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

export const MenuPage: React.FC<MenuPageProps> = ({
  community,
  onBack,
  onSelectSection,
}) => {
  const isManager = isManagerRole(community.role);

  return (
    <SubScreen title={`Меню — ${community.title}`} onBack={onBack}>
      <div data-bs-theme="dark" className="d-grid gap-2">
        <button
          type="button"
          className="btn btn-info text-dark fw-semibold text-start py-2 px-3 d-flex justify-content-between align-items-center"
          onClick={() => onSelectSection("game")}
        >
          <span>Игра</span>
          <span className="badge text-bg-dark text-info">Live-матч</span>
        </button>
        <button
          type="button"
          className="btn btn-info text-dark fw-semibold text-start py-2 px-3"
          onClick={() => onSelectSection("signup")}
        >
          Запись
        </button>
        <button
          type="button"
          className="btn btn-info text-dark fw-semibold text-start py-2 px-3"
          onClick={() => onSelectSection("reports")}
        >
          Отчёты
        </button>
        {isManager && (
          <>
            <button
              type="button"
              className="btn btn-info text-dark fw-semibold text-start py-2 px-3"
              onClick={() => onSelectSection("management")}
            >
              Управление
            </button>
            <button
              type="button"
              className="btn btn-info text-dark fw-semibold text-start py-2 px-3"
              onClick={() => onSelectSection("settings")}
            >
              Настройки
            </button>
          </>
        )}
      </div>
    </SubScreen>
  );
};
