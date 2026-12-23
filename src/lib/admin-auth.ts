export type AdminDecision = 'approve' | 'reject';

export const ADMIN_SESSION_MAX_AGE_SECONDS = 30 * 24 * 60 * 60; // 30 days sliding window via HttpOnly refresh token
export const ADMIN_ACCESS_ONLY_MAX_AGE_SECONDS = 3600;
const DEFAULT_COOKIE_NAME = 'sb-nwbqbfnawsssagtqlgot-auth-token';

export interface SupabaseAuthClientLike {
  auth: {
    getUser(jwt: string): Promise<{ data: { user: { email?: string | null } | null }; error: unknown }>;
    refreshSession(params: { refresh_token: string }): Promise<{
      data: {
        session: { access_token: string; refresh_token?: string | null; user?: { email?: string | null } | null } | null;
        user: { email?: string | null } | null;
      };
      error: unknown;
    }>;
  };
}

export interface SessionTokens {
  accessToken: string | null;
  refreshToken: string | null;
  cookieName: string;
}

export interface VerifiedSessionResult {
  email: string | null;
  refreshedCookieValue?: string;
  setCookieHeader?: string;
  cookieName: string;
  clearCookie?: boolean;
}

export function isExactAdmin(email: string | null | undefined, configuredEmail = process.env.ADMIN_EMAIL): email is string {
  return Boolean(configuredEmail && email && email === configuredEmail);
}

export function adminSessionCookieName(supabaseUrl = process.env.SUPABASE_URL): string {
  if (supabaseUrl) {
    try {
      const host = new URL(supabaseUrl.trim()).hostname;
      const ref = host.split('.')[0]?.toLowerCase();
      if (ref && /^[a-z0-9-]+$/.test(ref)) return `sb-${ref}-auth-token`;
    } catch {
      // Fall back to default cookie name.
    }
  }
  return DEFAULT_COOKIE_NAME;
}

export function buildAdminSessionCookieHeader(
  tokens: { access_token: string; refresh_token?: string | null },
  cookieName = adminSessionCookieName(),
): string {
  const payload = tokens.refresh_token
    ? { access_token: tokens.access_token, refresh_token: tokens.refresh_token }
    : { access_token: tokens.access_token };
  const maxAge = tokens.refresh_token ? ADMIN_SESSION_MAX_AGE_SECONDS : ADMIN_ACCESS_ONLY_MAX_AGE_SECONDS;
  const encoded = encodeURIComponent(JSON.stringify(payload));
  return `${cookieName}=${encoded}; Path=/; HttpOnly; Secure; SameSite=Lax; Max-Age=${maxAge}`;
}

export function buildClearedAdminSessionCookieHeader(cookieName = adminSessionCookieName()): string {
  return `${cookieName}=; Path=/; HttpOnly; Secure; SameSite=Lax; Max-Age=0`;
}

export function extractSessionTokens(request: Request): SessionTokens {
  const fallbackName = adminSessionCookieName();
  const auth = request.headers.get('authorization');
  if (auth?.startsWith('Bearer ')) {
    const bearer = auth.slice(7).trim() || null;
    if (bearer) return { accessToken: bearer, refreshToken: null, cookieName: fallbackName };
  }
  const cookies = request.headers.get('cookie') ?? '';
  const values = new Map<string, string>();
  let detectedName = fallbackName;
  for (const part of cookies.split(';')) {
    const at = part.indexOf('=');
    if (at < 1) continue;
    const key = part.slice(0, at).trim();
    const value = part.slice(at + 1).trim();
    if (/^sb-[a-z0-9-]+-auth-token(?:\.\d+)?$/.test(key)) {
      values.set(key, value);
      detectedName = key.replace(/\.\d+$/, '');
    }
  }
  if (!values.size) return { accessToken: null, refreshToken: null, cookieName: fallbackName };
  const merged = [...values.entries()].sort(([a], [b]) => a.localeCompare(b)).map(([, v]) => v).join('');
  try {
    const decoded = decodeURIComponent(merged);
    const raw = decoded.startsWith('base64-') ? Buffer.from(decoded.slice(7), 'base64').toString('utf8') : decoded;
    const session = JSON.parse(raw) as unknown;
    if (Array.isArray(session)) {
      return {
        accessToken: typeof session[0] === 'string' ? session[0] : null,
        refreshToken: typeof session[1] === 'string' ? session[1] : null,
        cookieName: detectedName,
      };
    }
    if (session && typeof session === 'object') {
      const obj = session as { access_token?: unknown; refresh_token?: unknown };
      return {
        accessToken: typeof obj.access_token === 'string' ? obj.access_token : null,
        refreshToken: typeof obj.refresh_token === 'string' ? obj.refresh_token : null,
        cookieName: detectedName,
      };
    }
    return { accessToken: null, refreshToken: null, cookieName: detectedName };
  } catch {
    return { accessToken: null, refreshToken: null, cookieName: detectedName };
  }
}

export function withUpdatedCookieHeader(rawCookieHeader: string | null, cookieName: string, encodedCookieValue: string): string {
  const chunkPrefix = `${cookieName}.`;
  const parts = (rawCookieHeader ?? '')
    .split(';')
    .map((part) => part.trim())
    .filter((part) => {
      if (!part || part.startsWith(`${cookieName}=`)) return false;
      if (!part.startsWith(chunkPrefix)) return true;
      const suffix = part.slice(chunkPrefix.length).split('=')[0] ?? '';
      return !/^\d+$/.test(suffix);
    });
  parts.push(`${cookieName}=${encodedCookieValue}`);
  return parts.join('; ');
}

export async function getVerifiedAdminEmail(request: Request): Promise<string | null> {
  const { accessToken } = extractSessionTokens(request);
  if (!accessToken) return null;
  try {
    const { createPublicSupabaseClient } = await import('./supabase-server');
    const { data, error } = await createPublicSupabaseClient().auth.getUser(accessToken);
    return error ? null : data.user?.email ?? null;
  } catch {
    return null;
  }
}

export async function requireAdmin(request: Request): Promise<string | null> {
  const identity = await getVerifiedAdminEmail(request);
  return isExactAdmin(identity) ? identity : null;
}

const RECENT_REFRESH_TTL_MS = 20_000;
const MAX_RECENT_REFRESH_ENTRIES = 50;
const inFlightRefreshes = new Map<string, Promise<VerifiedSessionResult>>();
const recentRefreshes = new Map<string, { result: VerifiedSessionResult; expiresAt: number }>();

function isTransientAuthError(error: unknown): boolean {
  if (!error || typeof error !== 'object') return false;
  const err = error as { status?: unknown; name?: unknown };
  if (err.name === 'AuthRetryableFetchError') return true;
  if (typeof err.status === 'number') {
    return err.status === 0 || err.status === 429 || err.status >= 500;
  }
  return false;
}

function cacheRecentRefresh(key: string, result: VerifiedSessionResult): void {
  const now = Date.now();
  for (const [entryKey, entry] of recentRefreshes.entries()) {
    if (entry.expiresAt <= now) recentRefreshes.delete(entryKey);
  }
  while (recentRefreshes.size >= MAX_RECENT_REFRESH_ENTRIES) {
    const oldestKey = recentRefreshes.keys().next().value;
    if (!oldestKey) break;
    recentRefreshes.delete(oldestKey);
  }
  recentRefreshes.set(key, { result, expiresAt: now + RECENT_REFRESH_TTL_MS });
}

/**
 * Verifies the admin session from the request and transparently rotates the session
 * via the HttpOnly refresh_token when the short-lived access_token expires.
 * Deduplicates concurrent refreshes for the same refresh_token and fails closed
 * without clearing the cookie on transient network/5xx errors.
 */
export async function verifyAndRefreshAdminSession(
  request: Request,
  client?: SupabaseAuthClientLike,
  configuredAdminEmail = process.env.ADMIN_EMAIL,
): Promise<VerifiedSessionResult> {
  const tokens = extractSessionTokens(request);
  if (!tokens.accessToken && !tokens.refreshToken) {
    return { email: null, cookieName: tokens.cookieName };
  }

  let authClient: SupabaseAuthClientLike;
  try {
    authClient = client ?? (await import('./supabase-server')).createPublicSupabaseClient();
  } catch {
    return { email: null, cookieName: tokens.cookieName };
  }

  if (tokens.accessToken) {
    try {
      const { data, error } = await authClient.auth.getUser(tokens.accessToken);
      const email = !error ? data.user?.email ?? null : null;
      if (isExactAdmin(email, configuredAdminEmail)) {
        return { email, cookieName: tokens.cookieName };
      }
      if (!error && email) {
        return {
          email: null,
          cookieName: tokens.cookieName,
          clearCookie: true,
          setCookieHeader: buildClearedAdminSessionCookieHeader(tokens.cookieName),
        };
      }
    } catch {
      // Fall through to refresh attempt if refresh_token is available.
    }
  }

  if (!tokens.refreshToken) {
    return {
      email: null,
      cookieName: tokens.cookieName,
      clearCookie: Boolean(tokens.accessToken),
      ...(tokens.accessToken ? { setCookieHeader: buildClearedAdminSessionCookieHeader(tokens.cookieName) } : {}),
    };
  }

  const refreshKey = `${configuredAdminEmail ?? ''}::${tokens.cookieName}::${tokens.refreshToken}`;
  const cached = recentRefreshes.get(refreshKey);
  if (cached && cached.expiresAt > Date.now()) {
    return cached.result;
  }
  recentRefreshes.delete(refreshKey);

  const pending = inFlightRefreshes.get(refreshKey);
  if (pending) {
    return pending;
  }

  const refreshPromise = (async (): Promise<VerifiedSessionResult> => {
    try {
      const { data, error } = await authClient.auth.refreshSession({ refresh_token: tokens.refreshToken! });
      if (error && isTransientAuthError(error)) {
        return { email: null, cookieName: tokens.cookieName };
      }
      const session = data.session;
      const email = !error ? (data.user?.email ?? session?.user?.email ?? null) : null;
      if (error || !session?.access_token || !isExactAdmin(email, configuredAdminEmail)) {
        return {
          email: null,
          cookieName: tokens.cookieName,
          clearCookie: true,
          setCookieHeader: buildClearedAdminSessionCookieHeader(tokens.cookieName),
        };
      }

      const nextRefresh = session.refresh_token ?? tokens.refreshToken!;
      const encodedValue = encodeURIComponent(JSON.stringify({
        access_token: session.access_token,
        refresh_token: nextRefresh,
      }));
      const result: VerifiedSessionResult = {
        email,
        cookieName: tokens.cookieName,
        refreshedCookieValue: encodedValue,
        setCookieHeader: buildAdminSessionCookieHeader(
          { access_token: session.access_token, refresh_token: nextRefresh },
          tokens.cookieName,
        ),
      };
      cacheRecentRefresh(refreshKey, result);
      return result;
    } catch {
      return { email: null, cookieName: tokens.cookieName };
    } finally {
      inFlightRefreshes.delete(refreshKey);
    }
  })();

  inFlightRefreshes.set(refreshKey, refreshPromise);
  return refreshPromise;
}
