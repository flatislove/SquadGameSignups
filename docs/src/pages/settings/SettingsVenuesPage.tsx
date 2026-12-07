import React, { useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import type { UserCommunity } from '../../features/communities/communities.api';
import { getSessionToken } from '../../features/auth/session-store';
import {
  createVenue,
  deleteVenue,
  fetchVenues,
  updateVenue,
  type Venue,
} from '../../features/venues/venues.api';
import type { ProblemDetails } from '../../shared/api/http-client';
import { SubScreen } from '../../components/SubScreen';

interface SettingsVenuesPageProps {
  community: UserCommunity;
  onBack: () => void;
}

export const SettingsVenuesPage: React.FC<SettingsVenuesPageProps> = ({
  community,
  onBack,
}) => {
  const queryClient = useQueryClient();
  const token = getSessionToken();
  const queryKey = ['venues', community.id] as const;

  const [name, setName] = useState('');
  const [address, setAddress] = useState('');
  const [editingId, setEditingId] = useState<number | null>(null);
  const [editName, setEditName] = useState('');
  const [editAddress, setEditAddress] = useState('');
  const [actionError, setActionError] = useState<ProblemDetails | null>(null);

  const venuesQuery = useQuery<Venue[], ProblemDetails>({
    queryKey,
    queryFn: () => fetchVenues(community.id, token!),
    enabled: Boolean(token),
  });

  const invalidateVenues = () =>
    queryClient.invalidateQueries({ queryKey });

  const createMutation = useMutation<
    Venue,
    ProblemDetails,
    { name: string; address: string | null }
  >({
    mutationFn: (payload) => createVenue(community.id, payload, token!),
    onSuccess: async () => {
      setActionError(null);
      setName('');
      setAddress('');
      await invalidateVenues();
    },
    onError: (err) => setActionError(err),
  });

  const updateMutation = useMutation<
    Venue,
    ProblemDetails,
    { venueId: number; name: string; address: string | null }
  >({
    mutationFn: ({ venueId, name: nextName, address: nextAddress }) =>
      updateVenue(
        community.id,
        venueId,
        { name: nextName, address: nextAddress },
        token!,
      ),
    onSuccess: async () => {
      setActionError(null);
      setEditingId(null);
      setEditName('');
      setEditAddress('');
      await invalidateVenues();
    },
    onError: (err) => setActionError(err),
  });

  const deleteMutation = useMutation<void, ProblemDetails, number>({
    mutationFn: (venueId) => deleteVenue(community.id, venueId, token!),
    onSuccess: async (_, deletedId) => {
      setActionError(null);
      if (editingId === deletedId) {
        setEditingId(null);
        setEditName('');
        setEditAddress('');
      }
      await invalidateVenues();
    },
    onError: (err) => setActionError(err),
  });

  const isMutating =
    createMutation.isPending ||
    updateMutation.isPending ||
    deleteMutation.isPending;

  const handleAdd = (e: React.FormEvent) => {
    e.preventDefault();
    if (!token) {
      return;
    }
    const trimmedName = name.trim();
    const trimmedAddress = address.trim();
    if (!trimmedName) {
      return;
    }
    setActionError(null);
    createMutation.mutate({
      name: trimmedName,
      address: trimmedAddress || null,
    });
  };

  const startEdit = (venue: Venue) => {
    setActionError(null);
    setEditingId(venue.id);
    setEditName(venue.name);
    setEditAddress(venue.address ?? '');
  };

  const cancelEdit = () => {
    setEditingId(null);
    setEditName('');
    setEditAddress('');
  };

  const saveEdit = (venueId: number) => {
    if (!token) {
      return;
    }
    const trimmedName = editName.trim();
    const trimmedAddress = editAddress.trim();
    if (!trimmedName) {
      return;
    }
    setActionError(null);
    updateMutation.mutate({
      venueId,
      name: trimmedName,
      address: trimmedAddress || null,
    });
  };

  const handleDelete = (venueId: number) => {
    if (!token) {
      return;
    }
    setActionError(null);
    deleteMutation.mutate(venueId);
  };

  const venues = venuesQuery.data ?? [];
  const loadError = venuesQuery.error ?? null;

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
                disabled={isMutating}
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
                disabled={isMutating}
                onChange={(e) => setAddress(e.target.value)}
              />
            </div>
          </div>
          <button
            type="submit"
            className="btn btn-primary mt-3"
            disabled={isMutating || !name.trim() || !token}
          >
            {createMutation.isPending ? 'Сохранение...' : 'Добавить площадку'}
          </button>
        </div>
      </form>

      {actionError && (
        <div className="alert alert-danger py-2 px-3 small mb-3" role="alert">
          <div className="fw-semibold">{actionError.title}</div>
          {actionError.detail && <div className="mt-1">{actionError.detail}</div>}
        </div>
      )}

      <h2 className="h6 mb-2">Площадки в базе</h2>

      {!token && (
        <div className="alert alert-warning py-2 px-3 small mb-0" role="alert">
          Сессия не найдена. Вернитесь на экран входа.
        </div>
      )}

      {token && venuesQuery.isLoading && (
        <div className="d-flex align-items-center gap-2 text-secondary py-2">
          <span className="spinner-border spinner-border-sm" aria-hidden="true" />
          <span className="small">Загрузка площадок...</span>
        </div>
      )}

      {token && !venuesQuery.isLoading && loadError && (
        <div className="alert alert-danger py-2 px-3 small mb-0" role="alert">
          <div className="fw-semibold">{loadError.title}</div>
          {loadError.detail && <div className="mt-1">{loadError.detail}</div>}
          <button
            type="button"
            className="btn btn-sm btn-outline-danger mt-2"
            onClick={() => venuesQuery.refetch()}
          >
            Повторить
          </button>
        </div>
      )}

      {token && !venuesQuery.isLoading && !loadError && venues.length === 0 && (
        <p className="text-body-secondary small m-0">
          Список площадок пока пуст.
        </p>
      )}

      {token && !venuesQuery.isLoading && !loadError && venues.length > 0 && (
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
                        disabled={isMutating}
                        onChange={(e) => setEditName(e.target.value)}
                      />
                      <input
                        type="text"
                        className="form-control form-control-sm"
                        value={editAddress}
                        disabled={isMutating}
                        onChange={(e) => setEditAddress(e.target.value)}
                      />
                      <div className="d-flex gap-2">
                        <button
                          type="button"
                          className="btn btn-success btn-sm"
                          disabled={isMutating || !editName.trim()}
                          onClick={() => saveEdit(venue.id)}
                        >
                          {updateMutation.isPending ? 'Сохранение...' : 'Сохранить'}
                        </button>
                        <button
                          type="button"
                          className="btn btn-outline-secondary btn-sm"
                          disabled={isMutating}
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
                          disabled={isMutating}
                          onClick={() => startEdit(venue)}
                        >
                          Редактировать
                        </button>
                        <button
                          type="button"
                          className="btn btn-outline-danger btn-sm"
                          disabled={isMutating}
                          onClick={() => handleDelete(venue.id)}
                        >
                          {deleteMutation.isPending ? 'Удаление...' : 'Удалить'}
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