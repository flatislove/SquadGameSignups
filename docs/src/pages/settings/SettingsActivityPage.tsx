import React, { useEffect, useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import type { UserCommunity } from '../../features/communities/communities.api';
import { getSessionToken } from '../../features/auth/session-store';
import {
  createCommunityAction,
  deleteCommunityAction,
  fetchCommunityActions,
  updateCommunityAction,
  type CommunityAction,
} from '../../features/community_actions/community-actions.api';
import type { ProblemDetails } from '../../shared/api/http-client';
import { SubScreen } from '../../components/SubScreen';
import {
  ACCENT_COLOR,
  DARK_INK_COLOR,
  PRIMARY_BTN_STYLE,
  RUSSO_ONE_STYLE,
  ensureRussoOneFontLoaded,
} from '../../pages/live_match/matchPage.types';

const parsePointsInput = (rawValue: string): number | null => {
  const normalized = rawValue.trim().replace(',', '.');
  if (!normalized) {
    return 0;
  }
  const parsed = Number(normalized);
  if (!Number.isFinite(parsed)) {
    return null;
  }
  return parsed;
};

const formatPoints = (points: number): string =>
  Number.isInteger(points) ? String(points) : points.toFixed(2);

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

interface SettingsActivityPageProps {
  community: UserCommunity;
  apiBaseUrl?: string;
  onBack: () => void;
}

export const SettingsActivityPage: React.FC<SettingsActivityPageProps> = ({
  community,
  onBack,
}) => {
  const queryClient = useQueryClient();
  const token = getSessionToken();
  const queryKey = ['community-actions', community.id] as const;

  const [isAddModalOpen, setIsAddModalOpen] = useState(false);
  const [title, setTitle] = useState('');
  const [pointsInput, setPointsInput] = useState('0');
  const [editingId, setEditingId] = useState<string | null>(null);
  const [editTitle, setEditTitle] = useState('');
  const [editPointsInput, setEditPointsInput] = useState('0');
  const [confirmDeleteId, setConfirmDeleteId] = useState<string | null>(null);
  const [deletingId, setDeletingId] = useState<string | null>(null);
  const [actionError, setActionError] = useState<ProblemDetails | null>(null);

  useEffect(() => {
    ensureRussoOneFontLoaded();
  }, []);

  useEffect(() => {
    setIsAddModalOpen(false);
    setTitle('');
    setPointsInput('0');
    setEditingId(null);
    setEditTitle('');
    setEditPointsInput('0');
    setConfirmDeleteId(null);
    setDeletingId(null);
    setActionError(null);
  }, [community.id]);

  const actionsQuery = useQuery<CommunityAction[], ProblemDetails>({
    queryKey,
    queryFn: () => fetchCommunityActions(community.id, token!),
    enabled: Boolean(token),
  });

  const invalidateActions = () =>
    queryClient.invalidateQueries({ queryKey });

  const createMutation = useMutation<
    CommunityAction,
    ProblemDetails,
    { community_id: string; title: string; points: number }
  >({
    mutationFn: (payload) => createCommunityAction(payload, token!),
    onSuccess: async () => {
      setActionError(null);
      setTitle('');
      setPointsInput('0');
      setIsAddModalOpen(false);
      await invalidateActions();
    },
    onError: (err) => setActionError(err),
  });

  const updateMutation = useMutation<
    CommunityAction,
    ProblemDetails,
    { actionId: string; title: string; points: number }
  >({
    mutationFn: ({ actionId, title: nextTitle, points: nextPoints }) =>
      updateCommunityAction(
        actionId,
        { title: nextTitle, points: nextPoints },
        token!,
      ),
    onSuccess: async () => {
      setActionError(null);
      setEditingId(null);
      setEditTitle('');
      setEditPointsInput('0');
      await invalidateActions();
    },
    onError: (err) => setActionError(err),
  });

  const deleteMutation = useMutation<void, ProblemDetails, string>({
    mutationFn: async (actionId) => {
      setDeletingId(actionId);
      await deleteCommunityAction(actionId, token!);
    },
    onSuccess: async (_, deletedId) => {
      setActionError(null);
      if (confirmDeleteId === deletedId) {
        setConfirmDeleteId(null);
      }
      if (editingId === deletedId) {
        setEditingId(null);
        setEditTitle('');
        setEditPointsInput('0');
      }
      await invalidateActions();
    },
    onError: (err) => setActionError(err),
    onSettled: (_, __, actionId) => {
      setDeletingId((prev) => (prev === actionId ? null : prev));
    },
  });

  const isMutating =
    createMutation.isPending ||
    updateMutation.isPending ||
    deleteMutation.isPending;

  const parsedCreatePoints = parsePointsInput(pointsInput);
  const parsedEditPoints = parsePointsInput(editPointsInput);

  const openAddModal = () => {
    setActionError(null);
    setConfirmDeleteId(null);
    setIsAddModalOpen(true);
  };

  const closeAddModal = () => {
    if (createMutation.isPending) return;
    setActionError(null);
    setIsAddModalOpen(false);
  };

  useEffect(() => {
    if (!isAddModalOpen) return;
    const prevOverflow = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape' && !createMutation.isPending) {
        setActionError(null);
        setIsAddModalOpen(false);
      }
    };
    window.addEventListener('keydown', handleKeyDown);
    return () => {
      document.body.style.overflow = prevOverflow;
      window.removeEventListener('keydown', handleKeyDown);
    };
  }, [isAddModalOpen, createMutation.isPending]);

  const handleAdd = (e: React.FormEvent) => {
    e.preventDefault();
    if (!token) {
      return;
    }
    const trimmedTitle = title.trim();
    if (!trimmedTitle || parsedCreatePoints === null) {
      return;
    }
    setActionError(null);
    createMutation.mutate({
      community_id: community.id,
      title: trimmedTitle,
      points: parsedCreatePoints,
    });
  };

  const startEdit = (action: CommunityAction) => {
    setActionError(null);
    setConfirmDeleteId(null);
    setEditingId(action.id);
    setEditTitle(action.title);
    setEditPointsInput(String(action.points));
  };

  const cancelEdit = () => {
    setActionError(null);
    setEditingId(null);
    setEditTitle('');
    setEditPointsInput('0');
  };

  const saveEdit = (actionId: string) => {
    if (!token) {
      return;
    }
    const trimmedTitle = editTitle.trim();
    if (!trimmedTitle || parsedEditPoints === null) {
      return;
    }
    setActionError(null);
    updateMutation.mutate({
      actionId,
      title: trimmedTitle,
      points: parsedEditPoints,
    });
  };

  const requestDelete = (actionId: string) => {
    if (!token) {
      return;
    }
    setActionError(null);
    setConfirmDeleteId((prev) => (prev === actionId ? null : actionId));
  };

  const cancelDelete = () => {
    setConfirmDeleteId(null);
  };

  const confirmDelete = (actionId: string) => {
    if (!token) {
      return;
    }
    setActionError(null);
    deleteMutation.mutate(actionId);
  };

  const actions = actionsQuery.data ?? [];
  const loadError = actionsQuery.error ?? null;

  return (
    <SubScreen title="Активности" onBack={onBack}>
      <div
        data-bs-theme="dark"
        className="text-light"
        style={{ fontVariantNumeric: 'tabular-nums' }}
      >
        <div className="d-flex align-items-center justify-content-between gap-2 mb-3">
          <h2
            className="h6 text-uppercase m-0 text-light"
            style={RUSSO_ONE_STYLE}
          >
            Активности в базе
          </h2>
          <button
            type="button"
            className="btn btn-sm text-uppercase"
            style={PRIMARY_BTN_STYLE}
            disabled={isMutating || !token}
            onClick={openAddModal}
          >
            Добавить
          </button>
        </div>

        {actionError && !isAddModalOpen && (
          <div className="alert alert-danger py-2 px-3 small mb-3" role="alert">
            <div className="fw-semibold">{actionError.title}</div>
            {actionError.detail && (
              <div className="mt-1">{actionError.detail}</div>
            )}
          </div>
        )}

        {!token && (
          <div className="alert alert-warning py-2 px-3 small mb-0" role="alert">
            Сессия не найдена. Вернитесь на экран входа.
          </div>
        )}

        {token && actionsQuery.isLoading && (
          <div className="d-flex align-items-center gap-2 text-body-secondary py-2">
            <span
              className="spinner-border spinner-border-sm"
              style={{ color: ACCENT_COLOR }}
              aria-hidden="true"
            />
            <span className="small">Загрузка активностей...</span>
          </div>
        )}

        {token && !actionsQuery.isLoading && loadError && (
          <div className="alert alert-danger py-2 px-3 small mb-0" role="alert">
            <div className="fw-semibold">{loadError.title}</div>
            {loadError.detail && (
              <div className="mt-1">{loadError.detail}</div>
            )}
            <button
              type="button"
              className="btn btn-sm text-uppercase mt-2"
              style={PRIMARY_BTN_STYLE}
              onClick={() => actionsQuery.refetch()}
            >
              Повторить
            </button>
          </div>
        )}

        {token && !actionsQuery.isLoading && !loadError && actions.length === 0 && (
          <p className="text-body-secondary small m-0">
            Список активностей пока пуст.
          </p>
        )}

        {token && !actionsQuery.isLoading && !loadError && actions.length > 0 && (
          <div className="d-grid gap-2">
            {actions.map((action) => {
              const isEditing = editingId === action.id;
              const isConfirmingDelete = confirmDeleteId === action.id;
              const isDeleting = deletingId === action.id;
              return (
                <div
                  key={action.id}
                  className="card bg-body-tertiary text-light border border-secondary-subtle rounded-3 shadow-sm"
                >
                  <div className="card-body py-2 px-3">
                    {isEditing ? (
                      <div className="d-grid gap-2">
                        <input
                          type="text"
                          className="form-control form-control-sm bg-dark text-light border-secondary-subtle"
                          value={editTitle}
                          disabled={isMutating}
                          onChange={(e) => setEditTitle(e.target.value)}
                        />
                        <input
                          type="number"
                          step="any"
                          className="form-control form-control-sm bg-dark text-light border-secondary-subtle"
                          style={{ fontVariantNumeric: 'tabular-nums' }}
                          placeholder="Вес"
                          value={editPointsInput}
                          disabled={isMutating}
                          onChange={(e) => setEditPointsInput(e.target.value)}
                        />
                        <div className="d-flex gap-2">
                          <button
                            type="button"
                            className="btn btn-sm text-uppercase"
                            style={PRIMARY_BTN_STYLE}
                            disabled={
                              isMutating ||
                              !editTitle.trim() ||
                              parsedEditPoints === null
                            }
                            onClick={() => saveEdit(action.id)}
                          >
                            {updateMutation.isPending
                              ? 'Сохранение...'
                              : 'Сохранить'}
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
                          <div className="min-w-0 flex-grow-1">
                            <div
                              className="text-uppercase text-light text-truncate"
                              style={RUSSO_ONE_STYLE}
                            >
                              {action.title}
                            </div>
                            <div
                              className="text-body-secondary small"
                              style={{ fontVariantNumeric: 'tabular-nums' }}
                            >
                              Вес:{' '}
                              <span style={{ color: ACCENT_COLOR }}>
                                {formatPoints(action.points)}
                              </span>
                            </div>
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
                              onClick={() => startEdit(action)}
                            >
                              <EditIcon />
                            </button>
                            <button
                              type="button"
                              className="btn btn-sm btn-danger d-inline-flex align-items-center justify-content-center p-2"
                              title="Удалить"
                              aria-label="Удалить"
                              aria-expanded={isConfirmingDelete}
                              disabled={isMutating}
                              onClick={() => requestDelete(action.id)}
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
                            aria-label={`Подтверждение удаления активности ${action.title}`}
                            className="mt-2 pt-2 border-top border-secondary-subtle d-flex align-items-center justify-content-between gap-2 flex-wrap"
                          >
                            <span className="small text-warning">
                              Подтвердите удаление активности «{action.title}»?
                            </span>
                            <div className="d-flex gap-2">
                              <button
                                type="button"
                                className="btn btn-sm btn-danger text-uppercase"
                                style={RUSSO_ONE_STYLE}
                                disabled={isMutating}
                                onClick={() => confirmDelete(action.id)}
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

        {isAddModalOpen && (
          <div
            role="dialog"
            aria-modal="true"
            aria-labelledby="addActivityModalTitle"
            className="position-fixed top-0 start-0 w-100 h-100 d-flex align-items-center justify-content-center p-3"
            style={{ backgroundColor: 'rgba(0, 0, 0, 0.72)', zIndex: 1050 }}
            onClick={closeAddModal}
          >
            <div
              className="card bg-dark text-light border border-secondary-subtle rounded-3 shadow w-100"
              style={{ maxWidth: '480px' }}
              onClick={(e) => e.stopPropagation()}
            >
              <div className="card-body">
                <div className="d-flex align-items-center justify-content-between gap-2 mb-3">
                  <h2
                    id="addActivityModalTitle"
                    className="h6 text-uppercase m-0"
                    style={{ ...RUSSO_ONE_STYLE, color: ACCENT_COLOR }}
                  >
                    Добавить активность
                  </h2>
                  <button
                    type="button"
                    className="btn-close btn-close-white"
                    aria-label="Закрыть"
                    disabled={createMutation.isPending}
                    onClick={closeAddModal}
                  />
                </div>

                {actionError && (
                  <div
                    className="alert alert-danger py-2 px-3 small mb-3"
                    role="alert"
                  >
                    <div className="fw-semibold">{actionError.title}</div>
                    {actionError.detail && (
                      <div className="mt-1">{actionError.detail}</div>
                    )}
                  </div>
                )}

                <form onSubmit={handleAdd}>
                  <div className="row g-2">
                    <div className="col-12 col-sm-8">
                      <label
                        htmlFor="actionTitle"
                        className="form-label small mb-1"
                      >
                        Название активности
                      </label>
                      <input
                        id="actionTitle"
                        type="text"
                        className="form-control bg-body-tertiary text-light border-secondary-subtle"
                        placeholder="Действие"
                        value={title}
                        disabled={createMutation.isPending}
                        onChange={(e) => setTitle(e.target.value)}
                      />
                    </div>
                    <div className="col-12 col-sm-4">
                      <label
                        htmlFor="actionPoints"
                        className="form-label small mb-1"
                      >
                        Вес
                      </label>
                      <input
                        id="actionPoints"
                        type="number"
                        step="any"
                        className="form-control bg-body-tertiary text-light border-secondary-subtle"
                        style={{ fontVariantNumeric: 'tabular-nums' }}
                        placeholder="0"
                        value={pointsInput}
                        disabled={createMutation.isPending}
                        onChange={(e) => setPointsInput(e.target.value)}
                      />
                    </div>
                  </div>
                  <div className="d-flex gap-2 mt-3">
                    <button
                      type="submit"
                      className="btn flex-grow-1 py-2 text-uppercase"
                      style={PRIMARY_BTN_STYLE}
                      disabled={
                        createMutation.isPending ||
                        !title.trim() ||
                        parsedCreatePoints === null ||
                        !token
                      }
                    >
                      {createMutation.isPending
                        ? 'Сохранение...'
                        : 'Добавить'}
                    </button>
                    <button
                      type="button"
                      className="btn btn-outline-secondary py-2 px-3 text-uppercase"
                      style={RUSSO_ONE_STYLE}
                      disabled={createMutation.isPending}
                      onClick={closeAddModal}
                    >
                      Отмена
                    </button>
                  </div>
                </form>
              </div>
            </div>
          </div>
        )}
      </div>
    </SubScreen>
  );
};
