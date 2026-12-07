import { useEffect, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { useMutation, useQuery } from '@tanstack/react-query';
import { authenticateWithTelegram } from '../features/auth/auth.api';
import {
  getSessionToken,
  setSelectedCommunityId,
  setSessionToken,
} from '../features/auth/session-store';
import { fetchMyCommunities, type UserCommunity } from '../features/communities/communities.api';
import type { ProblemDetails } from '../shared/api/http-client';
import { getTelegramInitData } from '../shared/telegram/telegram-env';

export function MenuLoginPage() {
  const navigate = useNavigate();
  const [token, setToken] = useState<string | null>(() => getSessionToken());
  const [selectedId, setSelectedId] = useState<number | ''>('');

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
      return authenticateWithTelegram(initData);
    },
    onSuccess: (data) => {
      setSessionToken(data.access_token);
      setToken(data.access_token);
    },
  });

  useEffect(() => {
    if (!token && !authMutation.isPending && !authMutation.isError) {
      authMutation.mutate();
    }
  }, [token, authMutation]);

  const communitiesQuery = useQuery<UserCommunity[], ProblemDetails>({
    queryKey: ['my-communities', token],
    queryFn: () => fetchMyCommunities(token!),
    enabled: Boolean(token),
    retry: 2,
  });

  useEffect(() => {
    const list = communitiesQuery.data ?? [];
    if (list.length === 0) {
      if (selectedId !== '') {
        setSelectedId('');
      }
      return;
    }
    const exists = selectedId !== '' && list.some((group) => group.id === selectedId);
    if (!exists) {
      setSelectedId(list[0].id);
    }
  }, [communitiesQuery.data, selectedId]);

  const handleApply = () => {
    if (selectedId === '') {
      return;
    }
    setSelectedCommunityId(Number(selectedId));
    navigate('/home', { replace: true });
  };

  const isLoading = authMutation.isPending || (Boolean(token) && communitiesQuery.isLoading);
  const error = (authMutation.error as ProblemDetails | null) ?? communitiesQuery.error ?? null;
  const communities = communitiesQuery.data ?? [];

  return (
    <main className="container py-4" style={{ maxWidth: 480 }}>
      <div className="card border-0 shadow-sm">
        <div className="card-body p-4">
          <h1 className="h5 mb-2">Вход</h1>
          <p className="text-secondary small mb-4">
            Проверяем ваше участие в подключённых группах Telegram.
          </p>

          {isLoading && (
            <div className="d-flex align-items-center gap-2 text-secondary py-2">
              <span className="spinner-border spinner-border-sm" aria-hidden="true" />
              <span>Загрузка групп...</span>
            </div>
          )}

          {!isLoading && error && (
            <div className="alert alert-danger mb-3" role="alert">
              <div className="fw-semibold">{error.title}</div>
              {error.detail && <div className="small mt-1">{error.detail}</div>}
              <button
                type="button"
                className="btn btn-sm btn-outline-danger mt-2"
                onClick={() => {
                  setSessionToken(null);
                  setToken(null);
                  authMutation.mutate();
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

          {!isLoading && !error && communities.length > 0 && (
            <div>
              <label htmlFor="communitySelect" className="form-label fw-medium">
                Доступные группы
              </label>
              <select
                id="communitySelect"
                className="form-select mb-3"
                value={selectedId}
                onChange={(e) => setSelectedId(Number(e.target.value))}
              >
                {communities.map((group) => (
                  <option key={group.id} value={group.id}>
                    {group.title}
                  </option>
                ))}
              </select>

              <button
                type="button"
                className="btn btn-primary w-100"
                disabled={selectedId === ''}
                onClick={handleApply}
              >
                Применить
              </button>
            </div>
          )}
        </div>
      </div>
    </main>
  );
}