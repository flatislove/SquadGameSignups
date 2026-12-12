import { useCallback, useEffect, useState } from 'react';
import { useMutation, useQuery } from '@tanstack/react-query';
import { applyCommunity, authenticateTelegram } from '../features/auth/auth.api';
import {
  getSessionToken,
  setSelectedCommunityId,
  setSessionToken,
} from '../features/auth/session-store';
import { fetchMyCommunities, type UserCommunity } from '../features/communities/communities.api';
import type { ProblemDetails } from '../shared/api/http-client';
import { getTelegramInitData } from '../shared/telegram/telegram-env';
import { WorkspaceFlow } from '../pages/WorkspaceFlow';
import {
  ACCENT_COLOR,
  PRIMARY_BTN_STYLE,
  RUSSO_ONE_STYLE,
  ensureRussoOneFontLoaded,
} from './live_match/matchPage.types';

export function MenuLoginPage() {
  const [token, setToken] = useState<string | null>(() => getSessionToken());
  const [selectedId, setSelectedId] = useState<string>('');
  const [isWorkspaceOpen, setIsWorkspaceOpen] = useState(false);

  useEffect(() => {
    ensureRussoOneFontLoaded();
  }, []);

  const authMutation = useMutation({
    mutationFn: async () => {
      const initData = getTelegramInitData();
      if (!initData) {
        throw {
          title: 'Нет данных Telegram',
          status: 401,
          detail: 'Откройте страницу через кнопку Menu в Telegram-боте.',
        } satisfies ProblemDetails;
      }
      return authenticateTelegram(initData);
    },
    onSuccess: (data) => {
      setSessionToken(data.access_token);
      setToken(data.access_token);
    },
  });

  const { mutate: runAuth, reset: resetAuth, status: authStatus } = authMutation;

  const startFreshAuth = useCallback(() => {
    setSessionToken(null);
    setToken(null);
    resetAuth();
    runAuth();
  }, [resetAuth, runAuth]);

  useEffect(() => {
    if (!token && authStatus === 'idle') {
      runAuth();
    }
  }, [token, authStatus, runAuth]);

  const communitiesQuery = useQuery<UserCommunity[], ProblemDetails>({
    queryKey: ['my-communities', token],
    queryFn: () => fetchMyCommunities(token!),
    enabled: Boolean(token),
    retry: (failureCount, err) => err.status !== 401 && failureCount < 2,
  });

  useEffect(() => {
    if (communitiesQuery.error?.status === 401 && token && authStatus !== 'pending') {
      startFreshAuth();
    }
  }, [communitiesQuery.error?.status, token, authStatus, startFreshAuth]);

  const communities = communitiesQuery.data ?? [];
  const selectedCommunity =
    selectedId === '' ? null : communities.find((group) => group.id === selectedId) ?? null;

  useEffect(() => {
    if (communities.length === 0) {
      if (selectedId !== '') {
        setSelectedId('');
      }
      return;
    }
    const exists = communities.some((group) => group.id === selectedId);
    if (!exists) {
      setSelectedId(communities[0].id);
    }
  }, [communities, selectedId]);

  const applyMutation = useMutation<void, ProblemDetails, UserCommunity>({
    mutationFn: async (community) => {
      if (!token) {
        throw {
          title: 'Нет сессии',
          status: 401,
          detail: 'Токен авторизации отсутствует. Повторите вход.',
        } satisfies ProblemDetails;
      }
      await applyCommunity(token, community.id, getTelegramInitData());
    },
    onSuccess: (_, community) => {
      setSelectedCommunityId(community.id);
      setIsWorkspaceOpen(true);
    },
  });

  const handleApply = () => {
    if (!selectedCommunity || applyMutation.isPending) {
      return;
    }
    applyMutation.mutate(selectedCommunity);
  };

  if (isWorkspaceOpen && selectedCommunity) {
    return (
      <WorkspaceFlow
        community={selectedCommunity}
        token={token ?? undefined}
        onExitToLogin={() => setIsWorkspaceOpen(false)}
      />
    );
  }

  const isLoading = authMutation.isPending || (Boolean(token) && communitiesQuery.isLoading);
  const error =
    (applyMutation.error as ProblemDetails | null) ??
    (authMutation.error as ProblemDetails | null) ??
    communitiesQuery.error ??
    null;

  const hasFoundGroups = !isLoading && !error && communities.length > 0;
  const subtitleText = isLoading
    ? 'Поиск групп'
    : hasFoundGroups
      ? null
      : error
        ? 'Не удалось загрузить список групп.'
        : 'Список доступных групп обновлён.';

  return (
    <div data-bs-theme="dark" className="bg-dark text-light min-vh-100">
      <main className="container py-4" style={{ maxWidth: 480 }}>
        <div className="card bg-body-tertiary text-light border border-secondary-subtle rounded-3 shadow-sm">
          <div className="card-body p-4">
            <h1
              className="h5 text-uppercase mb-2"
              style={{ ...RUSSO_ONE_STYLE, color: ACCENT_COLOR }}
            >
              Вход
            </h1>
            {subtitleText && (
              <p className="text-body-secondary small mb-3">{subtitleText}</p>
            )}

            <div style={{ minHeight: 148 }}>
              {isLoading && (
                <div className="d-flex align-items-center gap-2 text-body-secondary py-2">
                  <span
                    className="spinner-border spinner-border-sm"
                    style={{ color: ACCENT_COLOR }}
                    aria-hidden="true"
                  />
                  <span>Поиск групп</span>
                </div>
              )}

              {!isLoading && error && (
                <div className="alert alert-danger mb-0" role="alert">
                  <div className="fw-semibold">{error.title}</div>
                  {error.detail && <div className="small mt-1">{error.detail}</div>}
                  <button
                    type="button"
                    className="btn btn-sm btn-outline-danger text-uppercase mt-2"
                    style={RUSSO_ONE_STYLE}
                    onClick={() => {
                      applyMutation.reset();
                      if (error.status === 401 || !token || authMutation.error) {
                        startFreshAuth();
                      } else if (selectedCommunity) {
                        applyMutation.mutate(selectedCommunity);
                      } else {
                        void communitiesQuery.refetch();
                      }
                    }}
                  >
                    Повторить
                  </button>
                </div>
              )}

              {!isLoading && !error && communities.length === 0 && (
                <div className="alert alert-secondary mb-0" role="alert">
                  Вы не состоите ни в одной доступной группе.
                </div>
              )}

              {hasFoundGroups && (
                <div>
                  <label htmlFor="communitySelect" className="form-label fw-medium">
                    Доступные группы
                  </label>
                  <select
                    id="communitySelect"
                    className="form-select bg-dark text-light border-secondary-subtle mb-3"
                    value={selectedId}
                    disabled={applyMutation.isPending}
                    onChange={(e) => {
                      applyMutation.reset();
                      setSelectedId(e.target.value);
                    }}
                  >
                    {communities.map((group) => (
                      <option key={group.id} value={group.id}>
                        {group.title}
                      </option>
                    ))}
                  </select>

                  <button
                    type="button"
                    className="btn w-100 py-2 text-uppercase"
                    style={PRIMARY_BTN_STYLE}
                    disabled={!selectedCommunity || applyMutation.isPending}
                    onClick={handleApply}
                  >
                    {applyMutation.isPending ? 'Применяем...' : 'Применить'}
                  </button>
                </div>
              )}
            </div>
          </div>
        </div>
      </main>
    </div>
  );
}
