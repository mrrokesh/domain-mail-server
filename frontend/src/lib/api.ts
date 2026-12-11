import {
  ERROR_CODES,
  healthResponseSchema,
  isErrorCode,
  userHint,
  type ErrorCode,
} from '@mrrokesh/shared';
import { noteSource, resetSource } from './data-source';

const TOKEN_KEY = 'mrrokesh.token';

/** Vite `base` so production under /domain-mail/ hits /domain-mail/api/v1. */
function apiRoot(): string {
  const base = import.meta.env.BASE_URL || '/';
  return `${base.replace(/\/?$/, '/')}api/v1`;
}

export class ApiProblem extends Error {
  readonly code: ErrorCode;
  readonly httpStatus: number;
  readonly action: string;

  constructor(code: ErrorCode, httpStatus: number) {
    const spec = ERROR_CODES[code];
    super(spec.message || spec.meaning);
    this.name = 'ApiProblem';
    this.code = code;
    this.httpStatus = httpStatus;
    this.action = userHint(code);
  }
}

let reachability: Promise<'up' | 'down'> | null = null;

export function readToken(): string | null {
  return sessionStorage.getItem(TOKEN_KEY);
}

export function writeToken(token: string | null) {
  if (token) sessionStorage.setItem(TOKEN_KEY, token);
  else sessionStorage.removeItem(TOKEN_KEY);
}

export function resetApiCache() {
  reachability = null;
  resetSource();
}

async function probe(): Promise<'up' | 'down'> {
  if (!reachability) {
    reachability = (async () => {
      const controller = new AbortController();
      const timer = window.setTimeout(() => controller.abort(), 3000);
      try {
        const response = await fetch(`${apiRoot()}/health`, {
          headers: { Accept: 'application/json' },
          signal: controller.signal,
        });
        if (!response.ok) return 'down';
        const payload: unknown = await response.json();
        return healthResponseSchema.safeParse(payload).success ? 'up' : 'down';
      } catch {
        return 'down';
      } finally {
        window.clearTimeout(timer);
      }
    })();
  }
  const result = await reachability;
  // Only remember "up". One slow answer must not mark the API down for the whole visit.
  if (result === 'down') reachability = null;
  return result;
}

const USER_KEY = 'mrrokesh.user';
let refreshing: Promise<boolean> | null = null;

/**
 * Trades the refresh cookie for a new 15-minute access token. Refresh tokens rotate and a reused
 * one revokes the whole session, so concurrent callers must share a single in-flight refresh.
 */
function refreshAccess(): Promise<boolean> {
  if (refreshing) return refreshing;
  const attempt = (async () => {
    try {
      const response = await fetch(`${apiRoot()}/auth/refresh`, {
        method: 'POST',
        headers: { Accept: 'application/json', 'Content-Type': 'application/json' },
        body: '{}',
        credentials: 'same-origin',
      });
      if (!response.ok) return false;
      const payload = (await response.json()) as { accessToken?: unknown };
      if (typeof payload.accessToken !== 'string') return false;
      writeToken(payload.accessToken);
      return true;
    } catch {
      return false;
    }
  })();
  refreshing = attempt;
  void attempt.finally(() => {
    refreshing = null;
  });
  return attempt;
}

/** The session really is over (refresh refused): clear it and return to sign-in, then back here. */
function endSession() {
  writeToken(null);
  sessionStorage.removeItem(USER_KEY);
  const base = (import.meta.env.BASE_URL || '/').replace(/\/?$/, '/');
  const here = window.location.pathname;
  if (here.startsWith(`${base}login`)) return;
  const inApp = here.startsWith(base) ? here.slice(base.length - 1) : here;
  window.location.assign(
    `${base}login?expired=1&next=${encodeURIComponent(inApp + window.location.search)}`,
  );
}

async function request(
  path: string,
  init?: RequestInit,
  timeoutMs = 15000,
  retried = false,
): Promise<unknown> {
  const controller = new AbortController();
  const timer = window.setTimeout(() => controller.abort(), timeoutMs);
  try {
    const headers = new Headers(init?.headers);
    headers.set('Accept', 'application/json');
    if (init?.body && !headers.has('Content-Type')) {
      headers.set('Content-Type', 'application/json');
    }
    const token = readToken();
    if (token) headers.set('Authorization', `Bearer ${token}`);
    let response: Response;
    try {
      response = await fetch(`${apiRoot()}${path}`, {
        ...init,
        headers,
        signal: controller.signal,
      });
    } catch {
      // Aborted (slow) or offline. Either way, say so plainly instead of a raw browser error.
      throw new ApiProblem('API-SRV-503', 503);
    }
    const text = await response.text();
    let payload: unknown = null;
    if (text) {
      try {
        payload = JSON.parse(text) as unknown;
      } catch {
        payload = null;
      }
    }
    if (!response.ok) {
      const record =
        payload && typeof payload === 'object' ? (payload as { code?: unknown }) : undefined;
      const code =
        record && typeof record.code === 'string' && isErrorCode(record.code)
          ? record.code
          : 'API-SRV-500';
      // Expired access token: renew quietly and repeat the request once.
      if (response.status === 401 && token && !retried && !path.startsWith('/auth/')) {
        window.clearTimeout(timer);
        if (await refreshAccess()) return request(path, init, timeoutMs, true);
        endSession();
      }
      throw new ApiProblem(code, response.status);
    }
    return payload;
  } finally {
    window.clearTimeout(timer);
  }
}

/**
 * Live-only read. The `fallback` argument is ignored — preview/sample data is
 * never invented when the API is down or returns an unexpected body.
 */
export async function readOrFallback<T>(
  path: string,
  parse: (input: unknown) => T | null,
  _fallback?: T,
): Promise<T> {
  void _fallback;
  if ((await probe()) === 'down') throw new ApiProblem('API-SRV-503', 503);
  return readLive(path, parse);
}

export async function readLive<T>(path: string, parse: (input: unknown) => T | null): Promise<T> {
  const parsed = parse(await request(path));
  if (parsed == null) throw new ApiProblem('API-SRV-500', 500);
  noteSource('live');
  return parsed;
}

export async function writeLive<T>(
  path: string,
  init: RequestInit,
  parse: (input: unknown) => T | null,
): Promise<{ data: T; source: 'live' }> {
  const parsed = parse(await request(path, init, 45000));
  if (parsed == null) throw new ApiProblem('API-SRV-500', 500);
  noteSource('live');
  return { data: parsed, source: 'live' };
}

/**
 * Live-only write. The `fallback` factory is ignored — never invent success.
 */
export async function writeOrFallback<T>(
  path: string,
  init: RequestInit,
  parse: (input: unknown) => T | null,
  _fallback?: () => T,
): Promise<{ data: T; source: 'live' }> {
  void _fallback;
  if ((await probe()) === 'down') throw new ApiProblem('API-SRV-503', 503);
  return writeLive(path, init, parse);
}
