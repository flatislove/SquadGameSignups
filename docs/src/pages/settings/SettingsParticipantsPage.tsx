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
import {
  COMMUNITY_ROLES,
  COMMUNITY_ROLE_LABELS,
  formatCommunityRole,
  normalizeCommunityRole,
} from '../../shared/community-role';
import { SubScreen } from '../../components/SubScreen';
import {
  ACCENT_COLOR,
  DARK_INK_COLOR,
  PRIMARY_BTN_STYLE,
  RUSSO_ONE_STYLE,
  ensureRussoOneFontLoaded,
} from '../../pages/live_match/matchPage.types';

interface SettingsParticipantsPageProps {
  community: UserCommunity;
  onBack: () => void;
}

export type ParticipantGender = 'male' | 'female' | 'unknown';

const ROLE_OPTIONS: { value: TelegramGroupRole; label: string }[] =
  COMMUNITY_ROLES.map((roleValue) => ({
    value: roleValue,
    label: COMMUNITY_ROLE_LABELS[roleValue],
  }));

const GENDER_OPTIONS: { value: ParticipantGender; label: string }[] = [
  { value: 'unknown', label: 'Не указан' },
  { value: 'male', label: 'Мужской' },
  { value: 'female', label: 'Женский' },
];

function formatRole(role?: TelegramGroupRole | string | null): string {
  return formatCommunityRole(role);
}

function formatGender(gender?: ParticipantGender | string | null): string {
  switch (gender) {
    case 'male':
      return 'Мужской';
    case 'female':
      return 'Женский';
    case 'unknown':
    case undefined:
    case null:
    case '':
      return 'Не указан';
    default:
      return String(gender);
  }
}

function normalizeGender(gender?: ParticipantGender | string | null): ParticipantGender {
  if (gender === 'male' || gender === 'female') {
    return gender;
  }
  return 'unknown';
}

function normalizeUsername(raw: string): string | null {
  const cleaned = raw.trim().replace(/^@+/, '');
  return cleaned ? cleaned : null;
}

function parseTelegramId(raw: string): number | null {
  const digitsOnly = raw.trim();
  if (!digitsOnly) {
    return null;
  }
  if (!/^\d+$/.test(digitsOnly)) {
    return null;
  }
  const parsed = Number(digitsOnly);
  return Number.isSafeInteger(parsed) && parsed > 0 ? parsed : null;
}

export const SettingsParticipantsPage: React.FC<SettingsParticipantsPageProps> = ({
  community,
  onBack,
}) => {
  const queryClient = useQueryClient();
  const token = getSessionToken();
  const queryKey = ['participants', community.id] as const;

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

  const [deletingId, setDeletingId] = useState<string | null>(null);
  const [togglingId, setTogglingId] = useState<string | null>(null);
  const [actionError, setActionError] = useState<ProblemDetails | null>(null);

  useEffect(() => {
    ensureRussoOneFontLoaded();
  }, []);

  const participantsQuery = useQuery<Participant[], ProblemDetails>({
    queryKey,
    queryFn: () => fetchParticipants(community.id, token!),
    enabled: Boolean(token),
  });

  const invalidateParticipants = () =>
    queryClient.invalidateQueries({ queryKey });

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
    onSettled: () => setDeletingId(null),
  });

  const toggleActiveMutation = useMutation<
    Participant,
    ProblemDetails,
    { participantId: string; is_active: boolean }
  >({
    mutationFn: ({ participantId, is_active }) =>
      updateParticipant(community.id, participantId, { is_active }, token!),
    onSuccess: async (_, variables) => {
      setActionError(null);
      setTogglingId(null);
      queryClient.setQueryData<Participant[]>(queryKey, (old) =>
        old
          ?.map((p) =>
            p.id === variables.participantId
              ? { ...p, is_active: variables.is_active }
              : p
          )
          ?.filter(Boolean) ?? []
      );
    },
    onError: (err) => {
      setTogglingId(null);
      setActionError(err);
    },
  });

  const isMutating =
    createMutation.isPending ||
    updateMutation.isPending ||
    deleteMutation.isPending ||
    toggleActiveMutation.isPending;

  const parsedAddTgId = telegramId.trim() ? parseTelegramId(telegramId) : null;
  const hasInvalidAddTgId =
    telegramId.trim().length > 0 && parsedAddTgId === null;

  const parsedEditTgId = editTelegramId.trim()
    ? parseTelegramId(editTelegramId)
    : null;
  const hasInvalidEditTgId =
    editTelegramId.trim().length > 0 && parsedEditTgId === null;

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
    setEditingId(item.id);
    setEditName(item.name);
    setEditRole(normalizeCommunityRole(item.role) ?? 'member');
    setEditGender(normalizeGender((item as Participant & { gender?: string | null }).gender));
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

  const handleDelete = (participantId: string) => {
    if (!token) {
      return;
    }
    setActionError(null);
    deleteMutation.mutate(participantId);
  };

  const handleToggleActive = (item: Participant) => {
    if (!token) {
      return;
    }
    setActionError(null);
    setTogglingId(item.id);
    toggleActiveMutation.mutate({
      participantId: item.id,
      is_active: !item.is_active,
    });
  };

  const participants = participantsQuery.data ?? [];
  const loadError = participantsQuery.error ?? null;

  return (
    <SubScreen title="Участники" onBack={onBack}>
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
              Добавить участника ({community.title})
            </h2>
            <div className="row g-2">
              <div className="col-12 col-sm-6">
                <label htmlFor="participantName" className="form-label small mb-1">
                  Имя
                </label>
                <input
                  id="participantName"
                  type="text"
                  className="form-control bg-dark text-light border-secondary-subtle"
                  placeholder="Имя участника"
                  value={name}
                  disabled={isMutating}
                  onChange={(e) => setName(e.target.value)}
                />
              </div>

              <div className="col-12 col-sm-6">
                <label htmlFor="participantRole" className="form-label small mb-1">
                  Роль
                </label>
                <select
                  id="participantRole"
                  className="form-select bg-dark text-light border-secondary-subtle"
                  value={role}
                  disabled={isMutating}
                  onChange={(e) => setRole(e.target.value as TelegramGroupRole)}
                >
                  {ROLE_OPTIONS.map((opt) => (
                    <option key={opt.value} value={opt.value}>
                      {opt.label}
                    </option>
                  ))}
                </select>
              </div>

              <div className="col-12 col-sm-6">
                <label htmlFor="participantGender" className="form-label small mb-1">
                  Пол
                </label>
                <select
                  id="participantGender"
                  className="form-select bg-dark text-light border-secondary-subtle"
                  value={gender}
                  disabled={isMutating}
                  onChange={(e) => setGender(e.target.value as ParticipantGender)}
                >
                  {GENDER_OPTIONS.map((opt) => (
                    <option key={opt.value} value={opt.value}>
                      {opt.label}
                    </option>
                  ))}
                </select>
              </div>

              <div className="col-12 col-sm-6">
                <label htmlFor="participantUsername" className="form-label small mb-1">
                  Телеграм Username
                </label>
                <input
                  id="participantUsername"
                  type="text"
                  className="form-control bg-dark text-light border-secondary-subtle"
                  placeholder="@username"
                  value={telegramUsername}
                  disabled={isMutating}
                  onChange={(e) => setTelegramUsername(e.target.value)}
                />
              </div>

              <div className="col-12 col-sm-6">
                <label htmlFor="participantTgId" className="form-label small mb-1">
                  Телеграм ID
                </label>
                <input
                  id="participantTgId"
                  type="text"
                  inputMode="numeric"
                  className="form-control bg-dark text-light border-secondary-subtle"
                  style={{ fontVariantNumeric: 'tabular-nums' }}
                  placeholder="Например, 123456789"
                  value={telegramId}
                  disabled={isMutating}
                  onChange={(e) => setTelegramId(e.target.value)}
                />
              </div>
            </div>

            <button
              type="submit"
              className="btn w-100 py-2 text-uppercase mt-3"
              style={PRIMARY_BTN_STYLE}
              disabled={isMutating || !name.trim() || hasInvalidAddTgId || !token}
            >
              {createMutation.isPending ? 'Сохранение...' : 'Добавить участника'}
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
          Участники в базе
        </h2>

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
            {loadError.detail && <div className="mt-1">{loadError.detail}</div>}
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
              const isDeleting = deletingId === item.id;
              const formattedUsername = item.telegram_username
                ? `@${item.telegram_username.replace(/^@+/, '')}`
                : '—';
              const formattedTgId =
                item.telegram_id != null ? String(item.telegram_id) : '—';
              const itemGender = (item as Participant & { gender?: string | null }).gender;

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
                          className="form-control form-control-sm bg-dark text-light border-secondary-subtle"
                          style={{ fontVariantNumeric: 'tabular-nums' }}
                          placeholder="Телеграм ID"
                          value={editTelegramId}
                          disabled={isMutating}
                          onChange={(e) => setEditTelegramId(e.target.value)}
                        />
                        <div className="form-check mb-2">
                          <input
                            type="checkbox"
                            className="form-check-input"
                            checked={editIsActive}
                            onChange={(e) => setEditIsActive(e.target.checked)}
                            disabled={isMutating}
                          />
                          <label className="form-check-label small">Активный участник</label>
                        </div>
                        <div className="d-flex gap-2">
                          <button
                            type="button"
                            className="btn btn-sm text-uppercase"
                            style={PRIMARY_BTN_STYLE}
                            disabled={
                              isMutating || !editName.trim() || hasInvalidEditTgId
                            }
                            onClick={() => saveEdit(item.id)}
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
                      <div className="d-flex align-items-center justify-content-between gap-2">
                        <div>
                          <div
                            className="text-uppercase text-light"
                            style={RUSSO_ONE_STYLE}
                          >
                            {item.name}
                          </div>
                          <div
                            className="text-body-secondary small"
                            style={{ fontVariantNumeric: 'tabular-nums' }}
                          >
                            Роль: {formatRole(item.role)} · Пол: {formatGender(itemGender)} · Username: {formattedUsername} · ID: {formattedTgId}
                          </div>
                        </div>
                        <div className="d-flex align-items-center gap-2">
                          <span
                            className="badge border text-uppercase"
                            style={{
                              ...RUSSO_ONE_STYLE,
                              backgroundColor: item.is_active ? ACCENT_COLOR : DARK_INK_COLOR,
                              borderColor: item.is_active ? DARK_INK_COLOR : '#6c757d',
                              color: item.is_active ? DARK_INK_COLOR : '#adb5bd',
                            }}
                          >
                            {item.is_active ? 'Активен' : 'Неактивен'}
                          </span>
                          <button
                            type="button"
                            className="btn btn-sm text-uppercase"
                            style={PRIMARY_BTN_STYLE}
                            disabled={isMutating || togglingId === item.id}
                            onClick={() => handleToggleActive(item)}
                          >
                            {togglingId === item.id
                              ? '…'
                              : item.is_active
                              ? 'Заблокировать'
                              : 'Активировать'}
                          </button>
                          <button
                            type="button"
                            className="btn btn-sm text-uppercase"
                            style={PRIMARY_BTN_STYLE}
                            disabled={isMutating}
                            onClick={() => startEdit(item)}
                          >
                            Редактировать
                          </button>
                          <button
                            type="button"
                            className="btn btn-outline-danger btn-sm text-uppercase"
                            style={RUSSO_ONE_STYLE}
                            disabled={isMutating}
                            onClick={() => handleDelete(item.id)}
                          >
                            {isDeleting ? 'Удаление...' : 'Удалить'}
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
      </div>
    </SubScreen>
  );
};
