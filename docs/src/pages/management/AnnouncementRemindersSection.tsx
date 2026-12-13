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
          style={{ fontVariantNumeric: "tabular-nums" }}
          value={reminderAt}
          onChange={(e) => onReminderAtChange(e.target.value)}
          disabled={disabled}
        />
        <button
          type="button"
          className="btn btn-sm text-nowrap flex-shrink-0"
          style={PRIMARY_BTN_STYLE}
          onClick={onAddReminder}
          disabled={disabled || !reminderAt}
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
          {reminders.map((rem) => {
            const rawTimestamp = resolveReminderTimestamp(rem as ReminderWithAliases);
            return (
              <div
                key={rem.id}
                className="d-flex justify-content-between align-items-center bg-dark border border-secondary-subtle rounded-3 px-2 py-1 small"
              >
                <span
                  className="text-truncate"
                  style={{
                    color: ACCENT_COLOR,
                    fontVariantNumeric: "tabular-nums",
                  }}
                >
                  {formatReminderDate(rawTimestamp)}
                </span>
                <button
                  type="button"
                  className="btn btn-sm btn-link text-danger p-0 ms-2 text-decoration-none flex-shrink-0"
                  onClick={() => onRemoveReminder(rem.id)}
                  disabled={disabled}
                  aria-label="Удалить напоминание"
                >
                  ✕
                </button>
              </div>
            );
          })}
        </div>
      )}
    </div>
  );
};
