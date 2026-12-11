import React from "react";
import type { ReminderItem } from "../../features/announcements/announcement-presets";

interface AnnouncementRemindersSectionProps {
  reminders: ReminderItem[];
  reminderAt: string;
  reminderText: string;
  disabled: boolean;
  onReminderAtChange: (value: string) => void;
  onReminderTextChange: (value: string) => void;
  onAddReminder: () => void;
  onRemoveReminder: (id: string) => void;
}

export const AnnouncementRemindersSection: React.FC<
  AnnouncementRemindersSectionProps
> = ({
  reminders,
  reminderAt,
  reminderText,
  disabled,
  onReminderAtChange,
  onReminderTextChange,
  onAddReminder,
  onRemoveReminder,
}) => {
  return (
    <div className="border border-secondary-subtle rounded p-2 bg-dark">
      <div className="small fw-semibold mb-2">Напоминалки</div>
      <div className="row g-2 mb-2">
        <div className="col-12 col-sm-6">
          <input
            type="datetime-local"
            className="form-control form-control-sm bg-body-tertiary text-light border-secondary-subtle"
            value={reminderAt}
            onChange={(e) => onReminderAtChange(e.target.value)}
            disabled={disabled}
          />
        </div>
        <div className="col-12 col-sm-6 d-flex gap-2">
          <input
            type="text"
            className="form-control form-control-sm bg-body-tertiary text-light border-secondary-subtle"
            placeholder="Текст напоминалки"
            value={reminderText}
            onChange={(e) => onReminderTextChange(e.target.value)}
            disabled={disabled}
          />
          <button
            type="button"
            className="btn btn-sm btn-outline-info text-nowrap"
            onClick={onAddReminder}
            disabled={disabled || (!reminderAt && !reminderText.trim())}
          >
            +
          </button>
        </div>
      </div>

      {reminders.length === 0 ? (
        <div className="small text-body-secondary">Напоминалок пока нет.</div>
      ) : (
        <div className="d-grid gap-1">
          {reminders.map((rem) => (
            <div
              key={rem.id}
              className="d-flex justify-content-between align-items-center bg-body-tertiary rounded px-2 py-1 small"
            >
              <div className="text-break">
                {rem.remindAt ? (
                  <span className="text-info me-2">
                    {new Date(rem.remindAt).toLocaleString("ru-RU")}
                  </span>
                ) : null}
                <span>{rem.text}</span>
              </div>
              <button
                type="button"
                className="btn btn-sm btn-link text-danger p-0 ms-2 text-decoration-none"
                onClick={() => onRemoveReminder(rem.id)}
                disabled={disabled}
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
