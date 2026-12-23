import {
  buildAdminSessionCookieHeader,
  buildClearedAdminSessionCookieHeader,
  isExactAdmin,
  requireAdmin,
} from '../../../../lib/admin-auth';

export const dynamic = 'force-dynamic';

function json(body: unknown, status = 200, cookie?: string) {
  const headers = new Headers({
    'content-type': 'application/json; charset=utf-8',
    'cache-control': 'no-store, max-age=0',
    'x-content-type-options': 'nosniff',
  });
  if (cookie) headers.append('set-cookie', cookie);
  return new Response(JSON.stringify(body), { status, headers });
}

export async function GET(request: Request) {
  const actor = await requireAdmin(request);
  if (!actor) return json({ error: 'admin_authentication_required' }, 401);
  return json({ ok: true, authenticated: true });
}

export async function POST(request: Request) {
  let value: unknown;
  try { value = await request.json(); } catch { return json({ error: 'invalid_json' }, 400); }
  if (!value || typeof value !== 'object' || Array.isArray(value)) return json({ error: 'invalid_session' }, 400);
  const { access_token: token, refresh_token: refreshToken } = value as { access_token?: unknown; refresh_token?: unknown };
  if (typeof token !== 'string' || !token || token.length > 12000) return json({ error: 'invalid_session' }, 400);
  const safeRefresh = typeof refreshToken === 'string' && refreshToken.length > 0 && refreshToken.length <= 2000
    ? refreshToken
    : undefined;
  try {
    const { createPublicSupabaseClient } = await import('../../../../lib/supabase-server');
    const { data, error } = await createPublicSupabaseClient().auth.getUser(token);
    if (error || !isExactAdmin(data.user?.email)) return json({ error: 'admin_authentication_required' }, 401);
    return json(
      { ok: true, persistent: Boolean(safeRefresh) },
      200,
      buildAdminSessionCookieHeader({ access_token: token, refresh_token: safeRefresh }),
    );
  } catch {
    return json({ error: 'session_verification_unavailable' }, 503);
  }
}

export async function DELETE() {
  return json({ ok: true }, 200, buildClearedAdminSessionCookieHeader());
}
