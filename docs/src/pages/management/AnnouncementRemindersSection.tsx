import React, { useEffect } from "react";
import type { PaymentReminderItem } from "../../features/announcements/announcement-presets";

interface AnnouncementRemindersSectionProps {
  reminders: PaymentReminderItem[];
  reminderAt: string;
  disabled: boolean;
  onReminderAtChange: (value: string) => void;
  onAddReminder: () => void;
  onRemoveReminder: (id: string) => void;
}

const ACCENT_COLOR = "#d98a00";
const DARK_INK_COLOR = "#1e2024";
const RUSSO_ONE_STYLE: React.CSSProperties = {
  fontFamily: '"Russo One", sans-serif',
  fontWeight: 400,
};

const PRIMARY_BTN_STYLE: React.CSSProperties = {
  ...RUSSO_ONE_STYLE,
  backgroundColor: ACCENT_COLOR,
  borderColor: ACCENT_COLOR,
  color: DARK_INK_COLOR,
};

function ensureRussoOneFontLoaded(): void {
  if (typeof document === "undefined") {
    return;
  }
  const linkId = "google-font-russo-one";
  if (document.getElementById(linkId)) {
    return;
  }
  const link = document.createElement("link");
  link.id = linkId;
  link.rel = "stylesheet";
  link.href =
    "https://fonts.googleapis.com/css2?family=Russo+One&subset=cyrillic&display=swap";
  document.head.appendChild(link);
}

function formatReminderDate(value: string | undefined): string {
  if (!value) {
    return "—";
  }
  const parsed = new Date(value);
  if (Number.isNaN(parsed.getTime())) {
    return value;
  }
  return parsed.toLocaleString("ru-RU");
}

export const AnnouncementRemindersSection: React.FC<
  AnnouncementRemindersSectionProps
> = ({
  reminders,
  reminderAt,
  disabled,
  onReminderAtChange,
  onAddReminder,
  onRemoveReminder,
}) => {
  useEffect(() => {
    ensureRussoOneFontLoaded();
  }, []);

  return (
    <div
      data-bs-theme="dark"
      className="border border-secondary-subtle rounded-3 p-2 bg-body-tertiary text-light"
    >
      <div
        className="small text-uppercase mb-2"
        style={{ ...RUSSO_ONE_STYLE, color: ACCENT_COLOR }}
      >
        Напоминания об оплате
      </div>
      <div className="d-flex gap-2 mb-2">
        <input
          type="datetime-local"
          className="form-control form-control-sm bg-dark text-light border-secondary-subtle"
          value={reminderAt}
          onChange={(e) => onReminderAtChange(e.target.value)}
          disabled={disabled}
        />
        <button
          type="button"
          className="btn btn-sm text-nowrap"
          style={PRIMARY_BTN_STYLE}
          onClick={onAddReminder}
          disabled={disabled || !reminderAt}
        >
          +
        </button>
      </div>

      {reminders.length === 0 ? (
        <div className="small text-body-secondary">
          Напоминаний об оплате пока нет.
        </div>
      ) : (
        <div className="d-grid gap-1">
          {reminders.map((rem) => (
            <div
              key={rem.id}
              className="d-flex justify-content-between align-items-center bg-dark border border-secondary-subtle rounded-3 px-2 py-1 small"
            >
              <span
                style={{
                  color: ACCENT_COLOR,
                  fontVariantNumeric: "tabular-nums",
                }}
              >
                {formatReminderDate(rem.remindAt)}
              </span>
              <button
                type="button"
                className="btn btn-sm btn-link text-danger p-0 ms-2 text-decoration-none"
                onClick={() => onRemoveReminder(rem.id)}
                disabled={disabled}
                aria-label="Удалить напоминание"
              >
                ✕
              </button>
            </div>
          ))}
        </div>
      )}
    </div>
  );
};
