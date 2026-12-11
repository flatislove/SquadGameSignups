import React from "react";
import type { PaymentReminderItem } from "../../features/announcements/announcement-presets";

interface AnnouncementRemindersSectionProps {
  reminders: PaymentReminderItem[];
  reminderAt: string;
  disabled: boolean;
  onReminderAtChange: (value: string) => void;
  onAddReminder: () => void;
  onRemoveReminder: (id: string) => void;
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
  return (
    <div className="border border-secondary-subtle rounded p-2 bg-dark">
      <div className="small fw-semibold mb-2">Напоминания об оплате</div>
      <div className="d-flex gap-2 mb-2">
        <input
          type="datetime-local"
          className="form-control form-control-sm bg-body-tertiary text-light border-secondary-subtle"
          value={reminderAt}
          onChange={(e) => onReminderAtChange(e.target.value)}
          disabled={disabled}
        />
        <button
          type="button"
          className="btn btn-sm btn-outline-info text-nowrap"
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
              className="d-flex justify-content-between align-items-center bg-body-tertiary rounded px-2 py-1 small"
            >
              <span className="text-info">{formatReminderDate(rem.remindAt)}</span>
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
