import React, { useEffect, useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import type { UserCommunity } from '../../features/communities/communities.api';
import { getSessionToken } from '../../features/auth/session-store';
import {
  createParticipant,
  deleteParticipant,
  fetchParticipants,
  updateParticipant,
  type Participant,
  type TelegramGroupRole,
} from '../../features/participants/participants.api';
import type { ProblemDetails } from '../../shared/api/http-client';
import { normalizeCommunityRole } from '../../shared/community-role';
import { SubScreen } from '../../components/SubScreen';
import {
  ACCENT_COLOR,
  DARK_INK_COLOR,
  PRIMARY_BTN_STYLE,
  RUSSO_ONE_STYLE,
  ensureRussoOneFontLoaded,
} from '../../pages/live_match/matchPage.types';
import { ParticipantAddModal } from './ParticipantAddModal';
import {
  GENDER_OPTIONS,
  ROLE_OPTIONS,
  formatGender,
  formatRole,
  normalizeGender,
  normalizeUsername,
  parseTelegramId,
  type ParticipantGender,
} from './participants.helpers';

interface SettingsParticipantsPageProps {
  community: UserCommunity;
  apiBaseUrl?: string;
  onBack: () => void;
}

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

export const SettingsParticipantsPage: React.FC<SettingsParticipantsPageProps> = ({
  community,
  onBack,
}) => {
  const queryClient = useQueryClient();
  const token = getSessionToken();
  const queryKey = ['participants', community.id] as const;

  const [isAddModalOpen, setIsAddModalOpen] = useState(false);
  const [name, setName] = useState('');
  const [role, setRole] = useState<TelegramGroupRole>('member');
  const [gender, setGender] = useState<ParticipantGender>('unknown');
  const [telegramUsername, setTelegramUsername] = useState('');
  const [telegramId, setTelegramId] = useState('');

  const [editingId, setEditingId] = useState<string | null>(null);
  const [editName, setEditName] = useState('');
  const [editRole, setEditRole] = useState<TelegramGroupRole>('member');
  const [editGender, setEditGender] = useState<ParticipantGender>('unknown');
  const [editIsActive, setEditIsActive] = useState<boolean>(true);
  const [editTelegramUsername, setEditTelegramUsername] = useState('');
  const [editTelegramId, setEditTelegramId] = useState('');

  const [confirmDeleteId, setConfirmDeleteId] = useState<string | null>(null);
  const [deletingId, setDeletingId] = useState<string | null>(null);
  const [actionError, setActionError] = useState<ProblemDetails | null>(null);

  useEffect(() => {
    ensureRussoOneFontLoaded();
  }, []);

  useEffect(() => {
    setIsAddModalOpen(false);
    setName('');
    setRole('member');
    setGender('unknown');
    setTelegramUsername('');
    setTelegramId('');
    setEditingId(null);
    setConfirmDeleteId(null);
    setDeletingId(null);
    setActionError(null);
  }, [community.id]);

  const participantsQuery = useQuery<Participant[], ProblemDetails>({
    queryKey,
    queryFn: () => fetchParticipants(community.id, token!),
    enabled: Boolean(token),
  });

  const invalidateParticipants = async () => {
    await Promise.all([
      queryClient.invalidateQueries({ queryKey }),
      queryClient.invalidateQueries({
        queryKey: ['community-players', String(community.id)],
      }),
    ]);
  };

  const createMutation = useMutation<
    Participant,
    ProblemDetails,
    {
      name: string;
      role: TelegramGroupRole;
      gender: ParticipantGender;
      telegram_username: string | null;
      telegram_id: number | null;
    }
  >({
    mutationFn: (payload) => createParticipant(community.id, payload, token!),
    onSuccess: async () => {
      setActionError(null);
      setName('');
      setRole('member');
      setGender('unknown');
      setTelegramUsername('');
      setTelegramId('');
      setIsAddModalOpen(false);
      await invalidateParticipants();
    },
    onError: (err) => setActionError(err),
  });

  const updateMutation = useMutation<
    Participant,
    ProblemDetails,
    {
      participantId: string;
      name: string;
      role: TelegramGroupRole;
      gender: ParticipantGender;
      is_active: boolean;
      telegram_username: string | null;
      telegram_id: number | null;
    }
  >({
    mutationFn: ({
      participantId,
      name: nextName,
      role: nextRole,
      gender: nextGender,
      is_active: nextIsActive,
      telegram_username: nextUsername,
      telegram_id: nextTgId,
    }) =>
      updateParticipant(
        community.id,
        participantId,
        {
          name: nextName,
          role: nextRole,
          gender: nextGender,
          is_active: nextIsActive,
          telegram_username: nextUsername,
          telegram_id: nextTgId,
        },
        token!,
      ),
    onSuccess: async () => {
      setActionError(null);
      setEditingId(null);
      setEditName('');
      setEditRole('member');
      setEditGender('unknown');
      setEditTelegramUsername('');
      setEditTelegramId('');
      await invalidateParticipants();
    },
    onError: (err) => setActionError(err),
  });

  const deleteMutation = useMutation<void, ProblemDetails, string>({
    mutationFn: async (participantId) => {
      setDeletingId(participantId);
      await deleteParticipant(community.id, participantId, token!);
    },
    onSuccess: async (_, deletedId) => {
      setActionError(null);
      if (confirmDeleteId === deletedId) {
        setConfirmDeleteId(null);
      }
      if (editingId === deletedId) {
        setEditingId(null);
        setEditName('');
        setEditRole('member');
        setEditGender('unknown');
        setEditTelegramUsername('');
        setEditTelegramId('');
      }
      await invalidateParticipants();
    },
    onError: (err) => setActionError(err),
    onSettled: (_, __, participantId) => {
      setDeletingId((prev) => (prev === participantId ? null : prev));
    },
  });

  const isMutating =
    createMutation.isPending ||
    updateMutation.isPending ||
    deleteMutation.isPending;

  useEffect(() => {
    if (!editingId) return;
    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape' && !isMutating) {
        setActionError(null);
        setEditingId(null);
      }
    };
    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [editingId, isMutating]);

  const parsedAddTgId = telegramId.trim() ? parseTelegramId(telegramId) : null;
  const hasInvalidAddTgId =
    telegramId.trim().length > 0 && parsedAddTgId === null;

  const parsedEditTgId = editTelegramId.trim()
    ? parseTelegramId(editTelegramId)
    : null;
  const hasInvalidEditTgId =
    editTelegramId.trim().length > 0 && parsedEditTgId === null;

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

  const handleAdd = (e: React.FormEvent) => {
    e.preventDefault();
    if (!token) {
      return;
    }
    const trimmedName = name.trim();
    if (!trimmedName) {
      setActionError({
        title: 'Проверьте поля формы',
        status: 400,
        detail: 'Укажите имя участника.',
      });
      return;
    }
    if (hasInvalidAddTgId) {
      setActionError({
        title: 'Проверьте поля формы',
        status: 400,
        detail: 'Telegram ID должен быть положительным целым числом.',
      });
      return;
    }
    setActionError(null);
    createMutation.mutate({
      name: trimmedName,
      role,
      gender,
      telegram_username: normalizeUsername(telegramUsername),
      telegram_id: parsedAddTgId,
    });
  };

  const startEdit = (item: Participant) => {
    setActionError(null);
    setConfirmDeleteId(null);
    setEditingId(item.id);
    setEditName(item.name);
    setEditRole(normalizeCommunityRole(item.role) ?? 'member');
    setEditGender(
      normalizeGender((item as Participant & { gender?: string | null }).gender),
    );
    setEditTelegramUsername(item.telegram_username ?? '');
    setEditTelegramId(item.telegram_id != null ? String(item.telegram_id) : '');
    setEditIsActive(item.is_active ?? true);
  };

  const cancelEdit = () => {
    setActionError(null);
    setEditingId(null);
    setEditName('');
    setEditRole('member');
    setEditGender('unknown');
    setEditIsActive(true);
    setEditTelegramUsername('');
    setEditTelegramId('');
  };

  const saveEdit = (participantId: string) => {
    if (!token) {
      return;
    }
    const trimmedName = editName.trim();
    if (!trimmedName) {
      setActionError({
        title: 'Проверьте поля редактирования',
        status: 400,
        detail: 'Укажите имя участника.',
      });
      return;
    }
    if (hasInvalidEditTgId) {
      setActionError({
        title: 'Проверьте поля редактирования',
        status: 400,
        detail: 'Telegram ID должен быть положительным целым числом.',
      });
      return;
    }
    setActionError(null);
    updateMutation.mutate({
      participantId,
      name: trimmedName,
      role: editRole,
      gender: editGender,
      is_active: editIsActive,
      telegram_username: normalizeUsername(editTelegramUsername),
      telegram_id: parsedEditTgId,
    });
  };

  const requestDelete = (participantId: string) => {
    if (!token) {
      return;
    }
    setActionError(null);
    setConfirmDeleteId((prev) => (prev === participantId ? null : participantId));
  };

  const cancelDelete = () => {
    setConfirmDeleteId(null);
  };

  const confirmDelete = (participantId: string) => {
    if (!token) {
      return;
    }
    setActionError(null);
    deleteMutation.mutate(participantId);
  };

  const participants = participantsQuery.data ?? [];
  const loadError = participantsQuery.error ?? null;

  return (
    <SubScreen title="Участники" onBack={onBack}>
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
            Участники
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

        {token && participantsQuery.isLoading && (
          <div className="d-flex align-items-center gap-2 text-body-secondary py-2">
            <span
              className="spinner-border spinner-border-sm"
              style={{ color: ACCENT_COLOR }}
              aria-hidden="true"
            />
            <span className="small">Загрузка участников...</span>
          </div>
        )}

        {token && !participantsQuery.isLoading && loadError && (
          <div className="alert alert-danger py-2 px-3 small mb-0" role="alert">
            <div className="fw-semibold">{loadError.title}</div>
            {loadError.detail && (
              <div className="mt-1">{loadError.detail}</div>
            )}
            <button
              type="button"
              className="btn btn-sm text-uppercase mt-2"
              style={PRIMARY_BTN_STYLE}
              onClick={() => participantsQuery.refetch()}
            >
              Повторить
            </button>
          </div>
        )}

        {token && !participantsQuery.isLoading && !loadError && participants.length === 0 && (
          <p className="text-body-secondary small m-0">
            Список участников пока пуст.
          </p>
        )}

        {token && !participantsQuery.isLoading && !loadError && participants.length > 0 && (
          <div className="d-grid gap-2">
            {participants.map((item) => {
              const isEditing = editingId === item.id;
              const isConfirmingDelete = confirmDeleteId === item.id;
              const isDeleting = deletingId === item.id;
              const formattedUsername = item.telegram_username
                ? `@${item.telegram_username.replace(/^@+/, '')}`
                : '—';
              const formattedTgId =
                item.telegram_id != null ? String(item.telegram_id) : '—';
              const itemGender = (
                item as Participant & { gender?: string | null }
              ).gender;

              return (
                <div
                  key={item.id}
                  className="card bg-body-tertiary text-light border border-secondary-subtle rounded-3 shadow-sm"
                >
                  <div className="card-body py-2 px-3">
                    {isEditing ? (
                      <div className="d-grid gap-2">
                        <input
                          type="text"
                          className="form-control form-control-sm bg-dark text-light border-secondary-subtle"
                          placeholder="Имя"
                          value={editName}
                          disabled={isMutating}
                          onChange={(e) => setEditName(e.target.value)}
                        />
                        <select
                          className="form-select form-select-sm bg-dark text-light border-secondary-subtle"
                          value={editRole}
                          disabled={isMutating}
                          onChange={(e) =>
                            setEditRole(e.target.value as TelegramGroupRole)
                          }
                        >
                          {ROLE_OPTIONS.map((opt) => (
                            <option key={opt.value} value={opt.value}>
                              {opt.label}
                            </option>
                          ))}
                        </select>
                        <select
                          className="form-select form-select-sm bg-dark text-light border-secondary-subtle"
                          value={editGender}
                          disabled={isMutating}
                          onChange={(e) =>
                            setEditGender(e.target.value as ParticipantGender)
                          }
                        >
                          {GENDER_OPTIONS.map((opt) => (
                            <option key={opt.value} value={opt.value}>
                              {opt.label}
                            </option>
                          ))}
                        </select>
                        <input
                          type="text"
                          className="form-control form-control-sm bg-dark text-light border-secondary-subtle"
                          placeholder="@username"
                          value={editTelegramUsername}
                          disabled={isMutating}
                          onChange={(e) => setEditTelegramUsername(e.target.value)}
                        />
                        <input
                          type="text"
                          inputMode="numeric"
                          className={`form-control form-control-sm bg-dark text-light border-secondary-subtle ${
                            hasInvalidEditTgId ? 'is-invalid' : ''
                          }`}
                          style={{ fontVariantNumeric: 'tabular-nums' }}
                          placeholder="Телеграм ID"
                          value={editTelegramId}
                          disabled={isMutating}
                          onChange={(e) => setEditTelegramId(e.target.value)}
                        />
                        <div className="form-check form-switch d-flex align-items-center gap-2 ps-5 my-1">
                          <input
                            id={`participant-active-${item.id}`}
                            type="checkbox"
                            role="switch"
                            className="form-check-input ms-0"
                            style={{
                              width: '2.4em',
                              height: '1.25em',
                              cursor: isMutating ? 'default' : 'pointer',
                              backgroundColor: editIsActive
                                ? ACCENT_COLOR
                                : '#2b3035',
                              borderColor: editIsActive
                                ? DARK_INK_COLOR
                                : '#6c757d',
                            }}
                            checked={editIsActive}
                            onChange={(e) => setEditIsActive(e.target.checked)}
                            disabled={isMutating}
                          />
                          <label
                            htmlFor={`participant-active-${item.id}`}
                            className="form-check-label small"
                            style={{ cursor: isMutating ? 'default' : 'pointer' }}
                          >
                            Активный участник
                          </label>
                        </div>
                        <div className="d-flex gap-2">
                          <button
                            type="button"
                            className="btn btn-sm text-uppercase"
                            style={PRIMARY_BTN_STYLE}
                            disabled={
                              isMutating ||
                              !editName.trim() ||
                              hasInvalidEditTgId
                            }
                            onClick={() => saveEdit(item.id)}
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
                              {item.name}
                            </div>
                            <div
                              className="text-body-secondary small"
                              style={{ fontVariantNumeric: 'tabular-nums' }}
                            >
                              Роль: {formatRole(item.role)} · Пол:{' '}
                              {formatGender(itemGender)} · Username:{' '}
                              {formattedUsername} · ID: {formattedTgId}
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
                              onClick={() => startEdit(item)}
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
                              onClick={() => requestDelete(item.id)}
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
                          <div className="mt-2 pt-2 border-top border-secondary-subtle d-flex align-items-center justify-content-between gap-2 flex-wrap">
                            <span className="small text-warning">
                              Удалить участника «{item.name}»?
                            </span>
                            <div className="d-flex gap-2">
                              <button
                                type="button"
                                className="btn btn-sm btn-danger text-uppercase"
                                style={RUSSO_ONE_STYLE}
                                disabled={isMutating}
                                onClick={() => confirmDelete(item.id)}
                              >
                                {isDeleting ? 'Удаление...' : 'Удалить'}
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

        <ParticipantAddModal
          isOpen={isAddModalOpen}
          name={name}
          role={role}
          gender={gender}
          telegramUsername={telegramUsername}
          telegramId={telegramId}
          isSaving={createMutation.isPending}
          hasToken={Boolean(token)}
          hasInvalidTgId={hasInvalidAddTgId}
          error={actionError}
          onChangeName={setName}
          onChangeRole={setRole}
          onChangeGender={setGender}
          onChangeTelegramUsername={setTelegramUsername}
          onChangeTelegramId={setTelegramId}
          onSubmit={handleAdd}
          onClose={closeAddModal}
        />
      </div>
    </SubScreen>
  );
};
