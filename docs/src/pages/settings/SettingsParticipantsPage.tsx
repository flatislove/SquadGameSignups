import React, { useState } from "react";
import type { UserCommunity } from "../../features/communities/communities.api";
import { SubScreen } from "../../components/SubScreen";

export interface ParticipantItem {
  id: string;
  name: string;
  tgUserId: string;
}

interface SettingsParticipantsPageProps {
  community: UserCommunity;
  onBack: () => void;
}

export const SettingsParticipantsPage: React.FC<SettingsParticipantsPageProps> = ({
  community,
  onBack,
}) => {
  const [participants, setParticipants] = useState<ParticipantItem[]>([]);
  const [name, setName] = useState("");
  const [tgUserId, setTgUserId] = useState("");
  const [editingId, setEditingId] = useState<string | null>(null);
  const [editName, setEditName] = useState("");
  const [editTgUserId, setEditTgUserId] = useState("");

  const handleAdd = (e: React.FormEvent) => {
    e.preventDefault();
    const trimmedName = name.trim();
    const trimmedTgId = tgUserId.trim();
    if (!trimmedName || !trimmedTgId) {
      return;
    }
    const newItem: ParticipantItem = {
      id: `${Date.now()}-${Math.random().toString(36).slice(2, 7)}`,
      name: trimmedName,
      tgUserId: trimmedTgId,
    };
    setParticipants((prev) => [...prev, newItem]);
    setName("");
    setTgUserId("");
  };

  const startEdit = (item: ParticipantItem) => {
    setEditingId(item.id);
    setEditName(item.name);
    setEditTgUserId(item.tgUserId);
  };

  const cancelEdit = () => {
    setEditingId(null);
    setEditName("");
    setEditTgUserId("");
  };

  const saveEdit = (id: string) => {
    const trimmedName = editName.trim();
    const trimmedTgId = editTgUserId.trim();
    if (!trimmedName || !trimmedTgId) {
      return;
    }
    setParticipants((prev) =>
      prev.map((item) =>
        item.id === id ? { ...item, name: trimmedName, tgUserId: trimmedTgId } : item
      )
    );
    cancelEdit();
  };

  const handleDelete = (id: string) => {
    setParticipants((prev) => prev.filter((item) => item.id !== id));
    if (editingId === id) {
      cancelEdit();
    }
  };

  return (
    <SubScreen title="Участники" onBack={onBack}>
      <form onSubmit={handleAdd} className="card border-0 shadow-sm mb-4">
        <div className="card-body">
          <h2 className="h6 mb-3">Добавить участника ({community.title})</h2>
          <div className="row g-2">
            <div className="col-12 col-sm-6">
              <label htmlFor="participantName" className="form-label small mb-1">
                Имя
              </label>
              <input
                id="participantName"
                type="text"
                className="form-control"
                placeholder="Имя участника"
                value={name}
                onChange={(e) => setName(e.target.value)}
              />
            </div>
            <div className="col-12 col-sm-6">
              <label htmlFor="participantTgId" className="form-label small mb-1">
                Telegram ID
              </label>
              <input
                id="participantTgId"
                type="text"
                inputMode="numeric"
                className="form-control"
                placeholder="Например, 123456789"
                value={tgUserId}
                onChange={(e) => setTgUserId(e.target.value)}
              />
            </div>
          </div>
          <button type="submit" className="btn btn-primary mt-3">
            Добавить участника
          </button>
        </div>
      </form>

      <h2 className="h6 mb-2">Участники в базе</h2>
      {participants.length === 0 ? (
        <p className="text-body-secondary small m-0">
          Список участников пока пуст.
        </p>
      ) : (
        <div className="d-grid gap-2">
          {participants.map((item) => {
            const isEditing = editingId === item.id;
            return (
              <div key={item.id} className="card border-0 shadow-sm">
                <div className="card-body py-2 px-3">
                  {isEditing ? (
                    <div className="d-grid gap-2">
                      <input
                        type="text"
                        className="form-control form-control-sm"
                        value={editName}
                        onChange={(e) => setEditName(e.target.value)}
                      />
                      <input
                        type="text"
                        inputMode="numeric"
                        className="form-control form-control-sm"
                        value={editTgUserId}
                        onChange={(e) => setEditTgUserId(e.target.value)}
                      />
                      <div className="d-flex gap-2">
                        <button
                          type="button"
                          className="btn btn-success btn-sm"
                          onClick={() => saveEdit(item.id)}
                        >
                          Сохранить
                        </button>
                        <button
                          type="button"
                          className="btn btn-outline-secondary btn-sm"
                          onClick={cancelEdit}
                        >
                          Отмена
                        </button>
                      </div>
                    </div>
                  ) : (
                    <div className="d-flex align-items-center justify-content-between gap-2">
                      <div>
                        <div className="fw-medium">{item.name}</div>
                        <div className="text-body-secondary small">
                          ID: {item.tgUserId}
                        </div>
                      </div>
                      <div className="d-flex gap-2">
                        <button
                          type="button"
                          className="btn btn-outline-primary btn-sm"
                          onClick={() => startEdit(item)}
                        >
                          Редактировать
                        </button>
                        <button
                          type="button"
                          className="btn btn-outline-danger btn-sm"
                          onClick={() => handleDelete(item.id)}
                        >
                          Удалить
                        </button>
                      </div>
                    </div>
                  )}
                </div>
              </div>
            );
          })}
        </div>
      )}
    </SubScreen>
  );
};