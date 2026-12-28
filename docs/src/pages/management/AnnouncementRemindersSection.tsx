import React, { useEffect } from "react";
import type { PaymentReminderItem } from "../../features/announcements/announcement-presets";
import {
  ACCENT_COLOR,
  PRIMARY_BTN_STYLE,
  RUSSO_ONE_STYLE,
  ensureRussoOneFontLoaded,
} from "../../pages/live_match/matchPage.types";

interface AnnouncementRemindersSectionProps {
  reminders: PaymentReminderItem[];
  reminderAt: string;
  disabled: boolean;
  onReminderAtChange: (value: string) => void;
  onAddReminder: () => void;
  onRemoveReminder: (id: string) => void;
}

type ReminderWithAliases = PaymentReminderItem & {
  remind_at?: string;
  at?: string;
};

function resolveReminderTimestamp(rem: ReminderWithAliases): string | undefined {
  return rem.remindAt ?? rem.remind_at ?? rem.at;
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

function isValidReminderAt(value: string): boolean {
  if (!value.trim()) return false;
  return Number.isFinite(Date.parse(value));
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

  const canAddReminder = !disabled && isValidReminderAt(reminderAt);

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
          style={{
            fontVariantNumeric: "tabular-nums",
            colorScheme: "dark",
          }}
          value={reminderAt}
          onChange={(e) => onReminderAtChange(e.target.value)}
          disabled={disabled}
        />
        <button
          type="button"
          className="btn btn-sm text-nowrap flex-shrink-0"
          style={PRIMARY_BTN_STYLE}
          onClick={onAddReminder}
          disabled={!canAddReminder}
          aria-label="Добавить напоминание об оплате"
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
          {reminders.map((rem, index) => {
            const rawTimestamp = resolveReminderTimestamp(
              rem as ReminderWithAliases,
            );
            const formatted = formatReminderDate(rawTimestamp);
            const itemKey = rem.id || rawTimestamp || `reminder-${index}`;
            return (
              <div
                key={itemKey}
                className="d-flex justify-content-between align-items-center bg-dark border border-secondary-subtle rounded-3 px-2 py-1 small"
              >
                <span
                  className="text-truncate"
                  style={{
                    color: ACCENT_COLOR,
                    fontVariantNumeric: "tabular-nums",
                  }}
                >
                  {formatted}
                </span>
                <button
                  type="button"
                  className="btn btn-sm btn-link text-danger p-0 ms-2 d-inline-flex align-items-center justify-content-center flex-shrink-0"
                  onClick={() => onRemoveReminder(rem.id)}
                  disabled={disabled}
                  aria-label={`Удалить напоминание ${formatted}`}
                >
                  <svg
                    width="14"
                    height="14"
                    viewBox="0 0 16 16"
                    fill="none"
                    xmlns="http://www.w3.org/2000/svg"
                    aria-hidden="true"
                  >
                    <path
                      d="M4 4L12 12M12 4L4 12"
                      stroke="currentColor"
                      strokeWidth="1.75"
                      strokeLinecap="round"
                    />
                  </svg>
                </button>
              </div>
            );
          })}
        </div>
      )}
    </div>
  );
};
