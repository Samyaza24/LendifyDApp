// The one way the app talks to the server. Same-origin (`/api`), cookie
// session, and the CSRF header the API requires on every change.

import type { ErrorDto } from '@lendify/api/dto';
import { formatPeso } from '@lendify/domain';

export type ErrorKind = ErrorDto['error']['kind'] | 'network';

export class ApiError extends Error {
  constructor(
    readonly kind: ErrorKind,
    message: string,
    readonly status: number,
    readonly details?: Record<string, unknown>,
  ) {
    super(message);
    this.name = 'ApiError';
  }
}

/** Fired when the server says the session is gone, so the app can show sign-in */
export const SESSION_ENDED = 'lendify:session-ended';

async function request<T>(method: string, path: string, body?: unknown): Promise<T> {
  const isForm = body instanceof FormData;
  let res: Response;
  try {
    res = await fetch(`/api${path}`, {
      method,
      credentials: 'same-origin',
      headers: {
        ...(method === 'GET' ? {} : { 'x-csrf': '1' }),
        ...(body !== undefined && !isForm ? { 'content-type': 'application/json' } : {}),
      },
      body: body === undefined ? undefined : isForm ? body : JSON.stringify(body),
    });
  } catch {
    throw new ApiError('network', 'Cannot reach Lendify. Check your connection and try again.', 0);
  }
  if (res.status === 204) return undefined as T;
  const data = await res.json().catch(() => null);
  if (!res.ok) {
    const err = (data as ErrorDto | null)?.error;
    // Portal 401s concern the client session, not the staff one
    if (res.status === 401 && !path.startsWith('/portal')) window.dispatchEvent(new Event(SESSION_ENDED));
    throw new ApiError(err?.kind ?? 'invalid', err?.message ?? 'Something went wrong. Please try again.', res.status, err?.details);
  }
  return data as T;
}

export const api = {
  get: <T>(path: string) => request<T>('GET', path),
  post: <T = { ok: true }>(path: string, body: unknown = {}) => request<T>('POST', path, body),
  put: <T>(path: string, body: unknown) => request<T>('PUT', path, body),
  del: (path: string) => request<void>('DELETE', path),
  upload: <T>(path: string, file: File) => {
    const form = new FormData();
    form.append('file', file);
    return request<T>('POST', path, form);
  },
};

export function errorMessage(err: unknown): string {
  if (err instanceof ApiError) {
    if (err.kind === 'limit_exceeded' && typeof err.details?.available === 'number') {
      return `That is over your borrowing limit. You can still request up to ${formatPeso(err.details.available)}.`;
    }
    return err.message;
  }
  return 'Something went wrong. Please try again.';
}
