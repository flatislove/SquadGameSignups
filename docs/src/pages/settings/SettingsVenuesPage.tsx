import React, { useEffect, useState } from 'react';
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
import {
  ACCENT_COLOR,
  DARK_INK_COLOR,
  PRIMARY_BTN_STYLE,
  RUSSO_ONE_STYLE,
  ensureRussoOneFontLoaded,
} from '../../pages/live_match/matchPage.types';

interface SettingsVenuesPageProps {
  community: UserCommunity;
  onBack: () => void;
}

const normalizeMapLink = (value: string): string | null => {
  const trimmed = value.trim();
  return trimmed ? trimmed : null;
};

const EditIcon: React.FC = () => (
  <svg
    width="16"
    height="16"
    viewBox="0 0 24 24"
    fill="none"
    stroke="currentColor"
    strokeWidth="2.4"
    strokeLinecap="round"
    strokeLinejoin="round"
    aria-hidden="true"
  >
    <path d="M12 20h9" />
    <path d="M16.5 3.5a2.121 2.121 0 0 1 3 3L7 19l-4 1 1-4L16.5 3.5z" />
  </svg>
);

const DeleteIcon: React.FC = () => (
  <svg
    width="16"
    height="16"
    viewBox="0 0 24 24"
    fill="none"
    stroke="currentColor"
    strokeWidth="2.4"
    strokeLinecap="round"
    strokeLinejoin="round"
    aria-hidden="true"
  >
    <polyline points="3 6 5 6 21 6" />
    <path d="M19 6l-1 14a2 2 0 0 1-2 2H8a2 2 0 0 1-2-2L5 6" />
    <path d="M10 11v6" />
    <path d="M14 11v6" />
    <path d="M9 6V4a1 1 0 0 1 1-1h4a1 1 0 0 1 1 1v2" />
  </svg>
);

function resolveToken(): string {
  const stored = getSessionToken();
  if (stored && stored.trim()) {
    return stored.trim();
  }
  for (const storage of [window.sessionStorage, window.localStorage]) {
    for (const key of ['squad_session_token', 'auth_token', 'access_token', 'token', 'initData']) {
      try {
        const val = storage.getItem(key);
        if (val && val.trim()) {
          return val.trim();
        }
      } catch {
        // Ignore storage access errors
      }
    }
  }
  return '';
}

export const SettingsVenuesPage: React.FC<SettingsVenuesPageProps> = ({
  community,
  onBack,
}) => {
  const queryClient = useQueryClient();
  const token = resolveToken();
  const queryKey = ['venues', community.id] as const;

  const [name, setName] = useState('');
  const [mapLink, setMapLink] = useState('');
  const [editingId, setEditingId] = useState<string | null>(null);
  const [editName, setEditName] = useState('');
  const [editMapLink, setEditMapLink] = useState('');
  const [confirmDeleteId, setConfirmDeleteId] = useState<string | null>(null);
  const [deletingId, setDeletingId] = useState<string | null>(null);
  const [actionError, setActionError] = useState<ProblemDetails | null>(null);

  useEffect(() => {
    ensureRussoOneFontLoaded();
  }, []);

  useEffect(() => {
    setEditingId(null);
    setEditName('');
    setEditMapLink('');
    setConfirmDeleteId(null);
    setDeletingId(null);
    setActionError(null);
  }, [community.id]);

  const venuesQuery = useQuery<Venue[], ProblemDetails>({
    queryKey,
    queryFn: () => fetchVenues(community.id, token),
    enabled: Boolean(token),
  });

  const invalidateVenues = () =>
    queryClient.invalidateQueries({ queryKey });

  const createMutation = useMutation<
    Venue,
    ProblemDetails,
    { name: string; map_link: string | null }
  >({
    mutationFn: (payload) => createVenue(community.id, payload, token),
    onSuccess: async () => {
      setActionError(null);
      setName('');
      setMapLink('');
      await invalidateVenues();
    },
    onError: (err) => setActionError(err),
  });

  const updateMutation = useMutation<
    Venue,
    ProblemDetails,
    { venueId: string; name: string; map_link: string | null }
  >({
    mutationFn: ({ venueId, name: nextName, map_link: nextMapLink }) =>
      updateVenue(
        community.id,
        venueId,
        { name: nextName, map_link: nextMapLink },
        token,
      ),
    onSuccess: async () => {
      setActionError(null);
      setEditingId(null);
      setEditName('');
      setEditMapLink('');
      await invalidateVenues();
    },
    onError: (err) => setActionError(err),
  });

  const deleteMutation = useMutation<void, ProblemDetails, string>({
    mutationFn: async (venueId) => {
      setDeletingId(venueId);
      await deleteVenue(community.id, venueId, token);
    },
    onSuccess: async (_, deletedId) => {
      setActionError(null);
      if (confirmDeleteId === deletedId) {
        setConfirmDeleteId(null);
      }
      if (editingId === deletedId) {
        setEditingId(null);
        setEditName('');
        setEditMapLink('');
      }
      await invalidateVenues();
    },
    onError: (err) => setActionError(err),
    onSettled: () => setDeletingId(null),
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
    if (!trimmedName) {
      return;
    }
    setActionError(null);
    createMutation.mutate({
      name: trimmedName,
      map_link: normalizeMapLink(mapLink),
    });
  };

  const startEdit = (venue: Venue) => {
    setActionError(null);
    setConfirmDeleteId(null);
    setEditingId(venue.id);
    setEditName(venue.name);
    setEditMapLink(venue.map_link?.trim() ?? '');
  };

  const cancelEdit = () => {
    setActionError(null);
    setEditingId(null);
    setEditName('');
    setEditMapLink('');
  };

  const saveEdit = (venueId: string) => {
    if (!token) {
      return;
    }
    const trimmedName = editName.trim();
    if (!trimmedName) {
      return;
    }
    setActionError(null);
    updateMutation.mutate({
      venueId,
      name: trimmedName,
      map_link: normalizeMapLink(editMapLink),
    });
  };

  const requestDelete = (venueId: string) => {
    if (!token) {
      return;
    }
    setActionError(null);
    setConfirmDeleteId((prev) => (prev === venueId ? null : venueId));
  };

  const cancelDelete = () => {
    setConfirmDeleteId(null);
  };

  const confirmDelete = (venueId: string) => {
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
      <div data-bs-theme="dark" className="text-light">
        <form
          onSubmit={handleAdd}
          className="card bg-body-tertiary text-light border border-secondary-subtle rounded-3 shadow-sm mb-4"
        >
          <div className="card-body">
            <h2
              className="h6 text-uppercase mb-3"
              style={{ ...RUSSO_ONE_STYLE, color: ACCENT_COLOR }}
            >
              Добавить площадку
            </h2>
            <div className="row g-2">
              <div className="col-12 col-sm-6">
                <label htmlFor="venueName" className="form-label small mb-1">
                  Название площадки
                </label>
                <input
                  id="venueName"
                  type="text"
                  className="form-control bg-dark text-light border-secondary-subtle"
                  placeholder="Зал"
                  value={name}
                  disabled={isMutating}
                  onChange={(e) => setName(e.target.value)}
                />
              </div>
              <div className="col-12 col-sm-6">
                <label htmlFor="venueMapLink" className="form-label small mb-1">
                  Ссылка на карту или примечание
                </label>
                <input
                  id="venueMapLink"
                  type="text"
                  className="form-control bg-dark text-light border-secondary-subtle"
                  placeholder="Ссылка или ориентир"
                  value={mapLink}
                  disabled={isMutating}
                  onChange={(e) => setMapLink(e.target.value)}
                />
              </div>
            </div>
            <button
              type="submit"
              className="btn w-100 py-2 text-uppercase mt-3"
              style={PRIMARY_BTN_STYLE}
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

        <h2
          className="h6 text-uppercase mb-2 text-light"
          style={RUSSO_ONE_STYLE}
        >
          Площадки
        </h2>

        {!token && (
          <div className="alert alert-warning py-2 px-3 small mb-0" role="alert">
            Сессия не найдена. Вернитесь на экран входа.
          </div>
        )}

        {token && venuesQuery.isLoading && (
          <div className="d-flex align-items-center gap-2 text-body-secondary py-2">
            <span
              className="spinner-border spinner-border-sm"
              style={{ color: ACCENT_COLOR }}
              aria-hidden="true"
            />
            <span className="small">Загрузка площадок...</span>
          </div>
        )}

        {token && !venuesQuery.isLoading && loadError && (
          <div className="alert alert-danger py-2 px-3 small mb-0" role="alert">
            <div className="fw-semibold">{loadError.title}</div>
            {loadError.detail && <div className="mt-1">{loadError.detail}</div>}
            <button
              type="button"
              className="btn btn-sm text-uppercase mt-2"
              style={PRIMARY_BTN_STYLE}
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
              const isConfirmingDelete = confirmDeleteId === venue.id;
              const isDeleting = deletingId === venue.id;
              const displayMapLink = venue.map_link?.trim() || '';
              return (
                <div
                  key={venue.id}
                  className="card bg-body-tertiary text-light border border-secondary-subtle rounded-3 shadow-sm"
                >
                  <div className="card-body py-2 px-3">
                    {isEditing ? (
                      <div className="d-grid gap-2">
                        <input
                          type="text"
                          className="form-control form-control-sm bg-dark text-light border-secondary-subtle"
                          value={editName}
                          disabled={isMutating}
                          onChange={(e) => setEditName(e.target.value)}
                        />
                        <input
                          type="text"
                          className="form-control form-control-sm bg-dark text-light border-secondary-subtle"
                          placeholder="Ссылка на карту или примечание"
                          value={editMapLink}
                          disabled={isMutating}
                          onChange={(e) => setEditMapLink(e.target.value)}
                        />
                        <div className="d-flex gap-2">
                          <button
                            type="button"
                            className="btn btn-sm text-uppercase"
                            style={PRIMARY_BTN_STYLE}
                            disabled={isMutating || !editName.trim()}
                            onClick={() => saveEdit(venue.id)}
                          >
                            {updateMutation.isPending ? 'Сохранение...' : 'Сохранить'}
                          </button>
                          <button
                            type="button"
                            className="btn btn-outline-secondary btn-sm text-uppercase"
                            style={RUSSO_ONE_STYLE}
                            disabled={isMutating}
                            onClick={cancelEdit}
                          >
                            Отмена
                          </button>
                        </div>
                      </div>
                    ) : (
                      <>
                        <div className="d-flex align-items-center justify-content-between gap-2">
                          <div>
                            <div
                              className="text-uppercase text-light"
                              style={RUSSO_ONE_STYLE}
                            >
                              {venue.name}
                            </div>
                            {displayMapLink && (
                              <div className="text-body-secondary small text-break">
                                {displayMapLink}
                              </div>
                            )}
                          </div>
                          <div className="d-flex gap-1 flex-shrink-0">
                            <button
                              type="button"
                              className="btn btn-sm d-inline-flex align-items-center justify-content-center p-2"
                              style={{
                                backgroundColor: ACCENT_COLOR,
                                borderColor: ACCENT_COLOR,
                                color: DARK_INK_COLOR,
                              }}
                              title="Редактировать"
                              aria-label="Редактировать"
                              disabled={isMutating}
                              onClick={() => startEdit(venue)}
                            >
                              <EditIcon />
                            </button>
                            <button
                              type="button"
                              className="btn btn-sm btn-outline-danger d-inline-flex align-items-center justify-content-center p-2"
                              title="Удалить"
                              aria-label="Удалить"
                              aria-expanded={isConfirmingDelete}
                              disabled={isMutating}
                              onClick={() => requestDelete(venue.id)}
                            >
                              {isDeleting ? (
                                <span
                                  className="spinner-border spinner-border-sm"
                                  role="status"
                                  aria-label="Удаление"
                                />
                              ) : (
                                <DeleteIcon />
                              )}
                            </button>
                          </div>
                        </div>

                        {isConfirmingDelete && (
                          <div
                            role="group"
                            aria-label={`Подтверждение удаления площадки ${venue.name}`}
                            className="mt-2 pt-2 border-top border-secondary-subtle d-flex align-items-center justify-content-between gap-2 flex-wrap"
                          >
                            <span className="small text-warning">
                              Подтвердите удаление площадки «{venue.name}»?
                            </span>
                            <div className="d-flex gap-2">
                              <button
                                type="button"
                                className="btn btn-sm btn-danger text-uppercase"
                                style={RUSSO_ONE_STYLE}
                                disabled={isMutating}
                                onClick={() => confirmDelete(venue.id)}
                              >
                                {isDeleting ? 'Удаление...' : 'Подтвердить'}
                              </button>
                              <button
                                type="button"
                                className="btn btn-sm btn-outline-secondary text-uppercase"
                                style={RUSSO_ONE_STYLE}
                                disabled={isMutating}
                                onClick={cancelDelete}
                              >
                                Отмена
                              </button>
                            </div>
                          </div>
                        )}
                      </>
                    )}
                  </div>
                </div>
              );
            })}
          </div>
        )}
      </div>
    </SubScreen>
  );
};
