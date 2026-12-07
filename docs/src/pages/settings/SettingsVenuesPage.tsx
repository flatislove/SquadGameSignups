import React, { useState } from "react";
import type { UserCommunity } from "../../features/communities/communities.api";
import { SubScreen } from "../../components/SubScreen";

export interface VenueItem {
  id: string;
  name: string;
  address: string;
}

interface SettingsVenuesPageProps {
  community: UserCommunity;
  onBack: () => void;
}

export const SettingsVenuesPage: React.FC<SettingsVenuesPageProps> = ({
  community,
  onBack,
}) => {
  const [venues, setVenues] = useState<VenueItem[]>([]);
  const [name, setName] = useState("");
  const [address, setAddress] = useState("");
  const [editingId, setEditingId] = useState<string | null>(null);
  const [editName, setEditName] = useState("");
  const [editAddress, setEditAddress] = useState("");

  const handleAdd = (e: React.FormEvent) => {
    e.preventDefault();
    const trimmedName = name.trim();
    const trimmedAddress = address.trim();
    if (!trimmedName) {
      return;
    }
    const newVenue: VenueItem = {
      id: `${Date.now()}-${Math.random().toString(36).slice(2, 7)}`,
      name: trimmedName,
      address: trimmedAddress,
    };
    setVenues((prev) => [...prev, newVenue]);
    setName("");
    setAddress("");
  };

  const startEdit = (venue: VenueItem) => {
    setEditingId(venue.id);
    setEditName(venue.name);
    setEditAddress(venue.address);
  };

  const cancelEdit = () => {
    setEditingId(null);
    setEditName("");
    setEditAddress("");
  };

  const saveEdit = (id: string) => {
    const trimmedName = editName.trim();
    const trimmedAddress = editAddress.trim();
    if (!trimmedName) {
      return;
    }
    setVenues((prev) =>
      prev.map((venue) =>
        venue.id === id
          ? { ...venue, name: trimmedName, address: trimmedAddress }
          : venue
      )
    );
    cancelEdit();
  };

  const handleDelete = (id: string) => {
    setVenues((prev) => prev.filter((venue) => venue.id !== id));
    if (editingId === id) {
      cancelEdit();
    }
  };

  return (
    <SubScreen title="Площадки" onBack={onBack}>
      <form onSubmit={handleAdd} className="card border-0 shadow-sm mb-4">
        <div className="card-body">
          <h2 className="h6 mb-3">Добавить площадку ({community.title})</h2>
          <div className="row g-2">
            <div className="col-12 col-sm-6">
              <label htmlFor="venueName" className="form-label small mb-1">
                Название площадки
              </label>
              <input
                id="venueName"
                type="text"
                className="form-control"
                placeholder="Например, Зал №1"
                value={name}
                onChange={(e) => setName(e.target.value)}
              />
            </div>
            <div className="col-12 col-sm-6">
              <label htmlFor="venueAddress" className="form-label small mb-1">
                Адрес или примечание
              </label>
              <input
                id="venueAddress"
                type="text"
                className="form-control"
                placeholder="Адрес зала"
                value={address}
                onChange={(e) => setAddress(e.target.value)}
              />
            </div>
          </div>
          <button type="submit" className="btn btn-primary mt-3">
            Добавить площадку
          </button>
        </div>
      </form>

      <h2 className="h6 mb-2">Площадки в базе</h2>
      {venues.length === 0 ? (
        <p className="text-body-secondary small m-0">
          Список площадок пока пуст.
        </p>
      ) : (
        <div className="d-grid gap-2">
          {venues.map((venue) => {
            const isEditing = editingId === venue.id;
            return (
              <div key={venue.id} className="card border-0 shadow-sm">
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
                        className="form-control form-control-sm"
                        value={editAddress}
                        onChange={(e) => setEditAddress(e.target.value)}
                      />
                      <div className="d-flex gap-2">
                        <button
                          type="button"
                          className="btn btn-success btn-sm"
                          onClick={() => saveEdit(venue.id)}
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
                        <div className="fw-medium">{venue.name}</div>
                        {venue.address && (
                          <div className="text-body-secondary small">
                            {venue.address}
                          </div>
                        )}
                      </div>
                      <div className="d-flex gap-2">
                        <button
                          type="button"
                          className="btn btn-outline-primary btn-sm"
                          onClick={() => startEdit(venue)}
                        >
                          Редактировать
                        </button>
                        <button
                          type="button"
                          className="btn btn-outline-danger btn-sm"
                          onClick={() => handleDelete(venue.id)}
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