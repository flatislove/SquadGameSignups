import React, { useCallback, useEffect, useId, useRef, useState } from "react";
import type { UserCommunity } from "../features/communities/communities.api";
import { isManagerRole } from "../shared/community-role";
import { SubScreen } from "../components/SubScreen";
import {
  ACCENT_COLOR,
  DARK_INK_COLOR,
  PRIMARY_BTN_STYLE,
  RUSSO_ONE_STYLE,
  ensureRussoOneFontLoaded,
} from "./live_match/matchPage.types";

export type MenuSection =
  | "game"
  | "signup"
  | "reports"
  | "management"
  | "settings";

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

const MarqueeTitle: React.FC<{ text: string }> = ({ text }) => {
  const animId = useId().replace(/:/g, "");
  const containerRef = useRef<HTMLDivElement | null>(null);
  const firstCopyRef = useRef<HTMLSpanElement | null>(null);
  const [shiftPx, setShiftPx] = useState(0);

  const measure = useCallback(() => {
    const container = containerRef.current;
    const copy = firstCopyRef.current;
    if (!container || !copy) return;
    const containerWidth = container.clientWidth;
    const copyWidth = copy.scrollWidth;
    if (containerWidth > 0 && copyWidth > containerWidth + 4) {
      setShiftPx(Math.ceil(copyWidth));
    } else {
      setShiftPx(0);
    }
  }, []);

  useEffect(() => {
    measure();
    const raf = window.requestAnimationFrame(measure);
    if (typeof ResizeObserver === "undefined") {
      return () => window.cancelAnimationFrame(raf);
    }
    const observer = new ResizeObserver(measure);
    if (containerRef.current) observer.observe(containerRef.current);
    if (firstCopyRef.current) observer.observe(firstCopyRef.current);
    return () => {
      window.cancelAnimationFrame(raf);
      observer.disconnect();
    };
  }, [text, measure]);

  const isScrolling = shiftPx > 0;
  const durationSec = Math.max(5, Math.min(16, shiftPx / 35 + 2));

  return (
    <div
      ref={containerRef}
      className="w-100 overflow-hidden position-relative"
      style={{ maxWidth: "100%" }}
    >
      {isScrolling ? (
        <>
          <style>
            {`@keyframes ${animId} {
              0%, 15% { transform: translate3d(0, 0, 0); }
              100% { transform: translate3d(-${shiftPx}px, 0, 0); }
            }`}
          </style>
          <div
            className="d-inline-flex text-nowrap"
            style={{
              animation: `${animId} ${durationSec}s linear infinite`,
              willChange: "transform",
            }}
          >
            <span
              ref={firstCopyRef}
              className="d-inline-block"
              style={{ paddingRight: "2.5rem" }}
            >
              {text}
            </span>
            <span
              className="d-inline-block"
              style={{ paddingRight: "2.5rem" }}
              aria-hidden="true"
            >
              {text}
            </span>
          </div>
        </>
      ) : (
        <span ref={firstCopyRef} className="d-block text-truncate">
          {text}
        </span>
      )}
    </div>
  );
};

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

const LockIcon: React.FC = () => (
  <svg
    width="18"
    height="18"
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
    <rect x="3" y="11" width="18" height="11" rx="2" ry="2" />
    <path d="M7 11V7a5 5 0 0 1 10 0v4" />
  </svg>
);

const MenuIcon: React.FC<{ name: MenuIconName }> = ({ name }) => {
  const iconProps = {
    width: 21,
    height: 21,
    viewBox: "0 0 24 24",
    fill: "none",
    stroke: "currentColor",
    strokeWidth: 2.8,
    strokeLinecap: "round" as const,
    strokeLinejoin: "round" as const,
    className: "flex-shrink-0",
    style: { color: DARK_INK_COLOR },
    "aria-hidden": true as const,
  };

  switch (name) {
    case "game":
      return (
        <svg {...iconProps}>
          <circle cx="12" cy="12" r="10" />
          <path d="M12 2a10 10 0 0 0 0 20" />
          <path d="M2.5 9c5.5 1 9.5 5 10.5 10.5" />
          <path d="M9 2.5c1 5.5 5 9.5 10.5 10.5" />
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
    case "reports":
      return (
        <svg {...iconProps}>
          <line x1="18" y1="20" x2="18" y2="10" />
          <line x1="12" y1="20" x2="12" y2="4" />
          <line x1="6" y1="20" x2="6" y2="14" />
        </svg>
      );
    case "management":
      return (
        <svg {...iconProps}>
          <path d="M17 21v-2a4 4 0 0 0-4-4H5a4 4 0 0 0-4 4v2" />
          <circle cx="9" cy="7" r="4" />
          <path d="M23 21v-2a4 4 0 0 0-3-3.87" />
          <path d="M16 3.13a4 4 0 0 1 0 7.75" />
        </svg>
      );
    case "settings":
      return (
        <svg {...iconProps}>
          <circle cx="12" cy="12" r="3" />
          <path d="M19.4 15a1.65 1.65 0 0 0 .33 1.82l.06.06a2 2 0 1 1-2.83 2.83l-.06-.06a1.65 1.65 0 0 0-1.82-.33 1.65 1.65 0 0 0-1 1.51V21a2 2 0 0 1-4 0v-.09A1.65 1.65 0 0 0 9 19.4a1.65 1.65 0 0 0-1.82.33l-.06.06a2 2 0 1 1-2.83-2.83l-.06-.06a1.65 1.65 0 0 0 .33-1.82 1.65 1.65 0 0 0-1.51-1H3a2 2 0 0 1 0-4h.09A1.65 1.65 0 0 0 4.6 9a1.65 1.65 0 0 0-.33-1.82l-.06-.06a2 2 0 1 1 2.83-2.83l-.06-.06a1.65 1.65 0 0 0 1.82-.33H9a1.65 1.65 0 0 0 1-1.51V3a2 2 0 0 1 4 0v.09a1.65 1.65 0 0 0 1 1.51 1.65 1.65 0 0 0 1.82-.33l.06-.06a2 2 0 1 1 2.83 2.83l-.06-.06a1.65 1.65 0 0 0-.33 1.82V9a1.65 1.65 0 0 0 1.51 1H21a2 2 0 0 1 0 4h-.09a1.65 1.65 0 0 0-1.51 1z" />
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

  useEffect(() => {
    ensureRussoOneFontLoaded();
  }, []);

  const handleSelect = (item: MenuItemConfig, locked: boolean) => {
    if (locked) return;
    onSelectSection(item.section);
  };

  return (
    <SubScreen title={<MarqueeTitle text={community.title} />} onBack={onBack}>
      <div
        data-bs-theme="dark"
        className="card bg-body-tertiary border border-secondary-subtle text-light rounded-3"
      >
        <div className="card-body p-3">
          <div className="bg-dark border border-secondary rounded-3 p-3 d-grid gap-3">
            {MENU_ITEMS.map((item) => {
              const locked = Boolean(item.managerOnly && !isManager);
              return (
                <div key={item.section} className="d-grid gap-1">
                  <button
                    type="button"
                    disabled={locked}
                    aria-disabled={locked}
                    className="btn text-uppercase text-start px-3 d-flex justify-content-between align-items-center gap-2"
                    style={{
                      ...PRIMARY_BTN_STYLE,
                      minHeight: "48px",
                      paddingTop: "0.6rem",
                      paddingBottom: "0.6rem",
                      ...(locked
                        ? {
                            opacity: 0.5,
                            cursor: "not-allowed",
                          }
                        : {}),
                    }}
                    onClick={() => handleSelect(item, locked)}
                  >
                    <span className="d-flex align-items-center gap-2 text-truncate">
                      <MenuIcon name={item.icon} />
                      <span className="text-truncate">{item.label}</span>
                    </span>

                    <span className="d-flex align-items-center gap-2 flex-shrink-0">
                      {item.badgeText && (
                        <span
                          className="badge border text-uppercase fw-bold"
                          style={{
                            ...RUSSO_ONE_STYLE,
                            fontWeight: 700,
                            backgroundColor: ACCENT_COLOR,
                            borderColor: DARK_INK_COLOR,
                            color: DARK_INK_COLOR,
                          }}
                        >
                          {item.badgeText}
                        </span>
                      )}
                      {locked ? <LockIcon /> : <ChevronRightIcon />}
                    </span>
                  </button>
                </div>
              );
            })}
          </div>
        </div>
      </div>
    </SubScreen>
  );
};
