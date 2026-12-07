import { getSessionToken } from '../../features/auth/session-store';

export interface ProblemDetails {
  type?: string;
  title: string;
  status: number;
  detail?: string;
  instance?: string;
  traceId?: string;
}

const API_BASE_URL =
  (import.meta.env.VITE_API_BASE_URL as string | undefined)?.replace(/\/+$/, '') ??
  'https://volleyballrender.onrender.com';

export async function httpRequest<T>(
  path: string,
  options: RequestInit & { token?: string | null } = {},
): Promise<T> {
  const { token, headers, ...rest } = options;
  const effectiveToken = token ?? getSessionToken();

  const mergedHeaders = new Headers(headers);
  mergedHeaders.set('Accept', 'application/json');
  if (rest.body && !mergedHeaders.has('Content-Type')) {
    mergedHeaders.set('Content-Type', 'application/json');
  }
  if (effectiveToken) {
    mergedHeaders.set('Authorization', `Bearer ${effectiveToken}`);
  }

  const response = await fetch(`${API_BASE_URL}${path}`, {
    ...rest,
    headers: mergedHeaders,
  });

  if (!response.ok) {
    let problem: ProblemDetails = {
      title: 'Ошибка запроса',
      status: response.status,
      detail: response.statusText,
    };
    try {
      const data = (await response.json()) as Partial<ProblemDetails>;
      problem = {
        ...problem,
        ...data,
        status: response.status,
      };
    } catch {
      // ответ не в формате JSON
    }
    throw problem;
  }

  return (await response.json()) as T;
}