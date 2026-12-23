import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { NextRequest } from 'next/server';
import { middleware } from '../src/middleware';
import {
  ADMIN_ACCESS_ONLY_MAX_AGE_SECONDS,
  ADMIN_SESSION_MAX_AGE_SECONDS,
  buildAdminSessionCookieHeader,
  extractSessionTokens,
  getVerifiedAdminEmail,
  isExactAdmin,
  requireAdmin,
  verifyAndRefreshAdminSession,
  withUpdatedCookieHeader,
  type SupabaseAuthClientLike,
} from '../src/lib/admin-auth';
import { adminSecretsConfigured, adminSettingsPayload, getQueue, getSettings, publishItem, reviewItem, unpublishItem, updateItem } from '../src/lib/admin-api';

test('ADMIN_EMAIL allowlist requires exact identity and fails closed when unset', () => {
  assert.equal(isExactAdmin('admin@example.com', 'admin@example.com'), true);
  assert.equal(isExactAdmin('Admin@example.com', 'admin@example.com'), false);
  assert.equal(isExactAdmin('admin@example.com ', 'admin@example.com'), false);
  assert.equal(isExactAdmin('admin@example.com', ''), false);
  assert.equal(isExactAdmin(null, 'admin@example.com'), false);
});

test('caller-controlled headers, query, and cookies never establish verified identity', async () => {
  const req = new Request('https://example.invalid/api/admin/queue?email=admin%40example.com', { headers: { 'x-admin-email': 'admin@example.com', cookie: 'admin_email=admin%40example.com' } });
  assert.equal(await getVerifiedAdminEmail(req), null);
  assert.equal(await requireAdmin(req), null);
  const response = await getQueue(req);
  assert.equal(response.status, 401);
  assert.equal(response.headers.get('cache-control'), 'no-store, max-age=0');
});

test('admin middleware fails closed without a valid Supabase session', async () => {
  const forged = { headers: { 'x-admin-email': 'admin@example.com', cookie: 'admin_email=admin%40example.com' } };
  const page = await middleware(new NextRequest('https://example.invalid/admin?email=admin%40example.com', forged));
  assert.equal(page.status, 401);
  assert.equal(page.headers.get('cache-control'), 'no-store, max-age=0');
  const api = await middleware(new NextRequest('https://example.invalid/api/admin/queue?email=admin%40example.com', forged));
  assert.equal(api.status, 401);
  assert.deepEqual(await api.json(), { error: 'admin_authentication_required' });
});

test('only exact safe PWA shell resources bypass admin authentication', async () => {
  for (const path of ['/admin/sw.js', '/admin/manifest.webmanifest', '/admin/icon-192.png', '/admin/icon-512.png']) {
    for (const method of ['GET', 'HEAD']) assert.equal((await middleware(new NextRequest(`https://example.invalid${path}`, { method }))).headers.get('x-middleware-next'), '1');
    for (const method of ['POST', 'PUT', 'DELETE', 'OPTIONS']) assert.equal((await middleware(new NextRequest(`https://example.invalid${path}`, { method }))).status, 401);
  }
  for (const path of ['/admin/sw.js/extra', '/admin/manifest.webmanifest/extra', '/admin/unknown']) assert.equal((await middleware(new NextRequest(`https://example.invalid${path}`))).status, 401);
});

test('unauthorized review, edit, or publish cannot trigger a Supabase write', async () => {
  const id = 'informe:00000000-0000-4000-8000-000000000000';
  const req = new Request(`https://example.invalid/api/admin/items/${encodeURIComponent(id)}/approve`, { method: 'POST', headers: { 'content-type': 'application/json', 'x-admin-email': 'admin@example.com' }, body: JSON.stringify({ note: 'unauthorized' }) });
  assert.equal((await reviewItem(req, id, 'approve')).status, 401);

  const editReq = new Request(`https://example.invalid/api/admin/items/${encodeURIComponent(id)}`, { method: 'PATCH', headers: { 'content-type': 'application/json', 'x-admin-email': 'admin@example.com' }, body: JSON.stringify({ title: 'Nuevo', reportText: 'Texto suficientemente largo para pasar formato.', comparisonText: '' }) });
  const editRes = await updateItem(editReq, id);
  assert.equal(editRes.status, 401);
  assert.equal(editRes.headers.get('cache-control'), 'no-store, max-age=0');

  const pubReq = new Request(`https://example.invalid/api/admin/items/${encodeURIComponent(id)}/publish`, { method: 'POST', headers: { 'content-type': 'application/json', 'x-admin-email': 'admin@example.com' }, body: JSON.stringify({ note: 'unauthorized' }) });
  const pubRes = await publishItem(pubReq, id);
  assert.equal(pubRes.status, 401);
  assert.equal(pubRes.headers.get('cache-control'), 'no-store, max-age=0');

  const unpubReq = new Request(`https://example.invalid/api/admin/items/${encodeURIComponent(id)}/unpublish`, { method: 'POST', headers: { 'x-admin-email': 'admin@example.com' } });
  const unpubRes = await unpublishItem(unpubReq, id);
  assert.equal(unpubRes.status, 401);
  assert.equal(unpubRes.headers.get('cache-control'), 'no-store, max-age=0');
});

test('private admin service worker does not cache review responses', async () => {
  const worker = await readFile(new URL('../public/admin/sw.js', import.meta.url), 'utf8');
  assert.match(worker, /request\.method !== 'GET' \|\| url\.origin !== self\.location\.origin/);
  assert.match(worker, /event\.respondWith\(fetch\(request\)\)/);
  assert.doesNotMatch(worker, /caches\.(?:open|match|put)|cache\.addAll/);
});


test('settings stay hidden without a verified admin session', async () => {
  const response = await getSettings(new Request('https://example.invalid/api/admin/settings'));
  assert.equal(response.status, 401);
  assert.equal(response.headers.get('cache-control'), 'no-store, max-age=0');
  assert.deepEqual(await response.json(), { error: 'admin_authentication_required' });
});

test('admin secret flag reports presence of required server env without exposing values', () => {
  const complete = {
    SUPABASE_URL: 'https://synthetic.supabase.co',
    SUPABASE_ANON_KEY: 'synthetic-anon',
    SUPABASE_SERVICE_ROLE_KEY: 'synthetic-service-role',
    ADMIN_EMAIL: 'admin@example.com',
  };
  assert.equal(adminSecretsConfigured(complete), true);
  assert.equal(adminSecretsConfigured({ ...complete, GEMINI_GENERADORA_API_KEY: '' }), true);
  assert.equal(adminSecretsConfigured({ ...complete, SUPABASE_URL: 'http://synthetic.supabase.co' }), false);
  assert.equal(adminSecretsConfigured({ ...complete, SUPABASE_URL: 'not-a-url' }), false);
  assert.equal(adminSecretsConfigured({ ...complete, SUPABASE_SERVICE_ROLE_KEY: '   ' }), false);
  assert.equal(adminSecretsConfigured({ ...complete, ADMIN_EMAIL: undefined }), false);
  assert.equal(adminSecretsConfigured({}), false);
});

test('settings derives secretsConfigured and reports persistence accurately from runtime probe', async () => {
  const source = await readFile(new URL('../src/lib/admin-api.ts', import.meta.url), 'utf8');
  assert.match(source, /secretsConfigured:\s*configured/);
  assert.doesNotMatch(source, /secretsConfigured:\s*true/);
  assert.doesNotMatch(source, /supabase_service_role_atomic_review_rpc/);

  const completeEnv = {
    SUPABASE_URL: 'https://synthetic.supabase.co',
    SUPABASE_ANON_KEY: 'synthetic-anon',
    SUPABASE_SERVICE_ROLE_KEY: 'synthetic-service-role',
    ADMIN_EMAIL: 'admin@example.com',
  };
  const unprobed = adminSettingsPayload(completeEnv);
  assert.equal(unprobed.secretsConfigured, true);
  assert.equal(unprobed.persistence, 'not_verified_at_runtime');
  assert.equal(unprobed.runtimeCheck.checked, false);
  assert.equal(unprobed.publicationEnabled, false);
  assert.equal(unprobed.rssIngestionEnabled, false);
  assert.equal(unprobed.pushEnabled, false);

  const verified = adminSettingsPayload(completeEnv, {
    checked: true,
    ok: true,
    tablesOk: true,
    rpcOk: true,
    checkedAt: '2026-12-20T18:55:00.000Z',
  });
  assert.equal(verified.persistence, 'verified_at_runtime');
  assert.equal(verified.runtimeCheck.ok, true);

  const failed = adminSettingsPayload(completeEnv, {
    checked: true,
    ok: false,
    tablesOk: true,
    rpcOk: false,
    checkedAt: '2026-12-20T18:55:00.000Z',
  });
  assert.equal(failed.persistence, 'runtime_check_failed');
  assert.equal(failed.runtimeCheck.rpcOk, false);

  const missing = adminSettingsPayload({});
  assert.equal(missing.secretsConfigured, false);
  assert.equal(missing.persistence, 'not_verified_at_runtime');
});

test('only login page and session exchange endpoints bypass admin authentication', async () => {
  assert.equal((await middleware(new NextRequest('https://example.invalid/admin/login'))).headers.get('x-middleware-next'), '1');
  assert.equal((await middleware(new NextRequest('https://example.invalid/api/admin/session', { method: 'POST' }))).headers.get('x-middleware-next'), '1');
  assert.equal((await middleware(new NextRequest('https://example.invalid/api/admin/session', { method: 'DELETE' }))).headers.get('x-middleware-next'), '1');
  assert.equal((await middleware(new NextRequest('https://example.invalid/admin'))).status, 401);
  assert.equal((await middleware(new NextRequest('https://example.invalid/api/admin/queue', { method: 'POST' }))).status, 401);
  assert.equal((await middleware(new NextRequest('https://example.invalid/api/admin/editorial/discover'))).status, 401);
  assert.equal((await middleware(new NextRequest('https://example.invalid/api/admin/editorial/propose', { method: 'POST' }))).status, 401);
});

test('admin-data uses explicit column projections instead of select(*)', async () => {
  const source = await readFile(new URL('../src/lib/admin-data.ts', import.meta.url), 'utf8');
  assert.doesNotMatch(source, /\.select\(['"]\*['"]\)/);
});

test('persistent admin session cookie uses HttpOnly, Secure, SameSite=Lax and 30-day Max-Age only with refresh_token', () => {
  const persistent = buildAdminSessionCookieHeader(
    { access_token: 'acc-1', refresh_token: 'ref-1' },
    'sb-demo-auth-token',
  );
  assert.match(persistent, /^sb-demo-auth-token=/);
  assert.match(persistent, /HttpOnly/);
  assert.match(persistent, /Secure/);
  assert.match(persistent, /SameSite=Lax/);
  assert.match(persistent, new RegExp(`Max-Age=${ADMIN_SESSION_MAX_AGE_SECONDS}`));

  const shortOnly = buildAdminSessionCookieHeader(
    { access_token: 'acc-1' },
    'sb-demo-auth-token',
  );
  assert.match(shortOnly, new RegExp(`Max-Age=${ADMIN_ACCESS_ONLY_MAX_AGE_SECONDS}`));
});

test('verifyAndRefreshAdminSession rotates expired access_token via HttpOnly refresh_token and fails closed when revoked or non-admin', async () => {
  const makeCookieReq = (payload: Record<string, string>) => new Request('https://example.invalid/admin', {
    headers: { cookie: `other=1; sb-demo-auth-token=${encodeURIComponent(JSON.stringify(payload))}` },
  });

  // 1. Valid access_token succeeds without refreshSession.
  let refreshCalls = 0;
  const activeClient: SupabaseAuthClientLike = {
    auth: {
      async getUser() { return { data: { user: { email: 'admin@example.com' } }, error: null }; },
      async refreshSession() { refreshCalls += 1; return { data: { session: null, user: null }, error: new Error('unused') }; },
    },
  };
  const validRes = await verifyAndRefreshAdminSession(
    makeCookieReq({ access_token: 'live-jwt', refresh_token: 'ref-1' }),
    activeClient,
    'admin@example.com',
  );
  assert.equal(validRes.email, 'admin@example.com');
  assert.equal(validRes.setCookieHeader, undefined);
  assert.equal(refreshCalls, 0);

  // 2. Expired access_token + valid admin refresh_token rotates both tokens and updates cookie.
  const rotatingClient: SupabaseAuthClientLike = {
    auth: {
      async getUser() { return { data: { user: null }, error: new Error('jwt expired') }; },
      async refreshSession({ refresh_token }) {
        assert.equal(refresh_token, 'ref-old');
        return {
          data: {
            session: { access_token: 'new-jwt', refresh_token: 'ref-new', user: { email: 'admin@example.com' } },
            user: { email: 'admin@example.com' },
          },
          error: null,
        };
      },
    },
  };
  const rotated = await verifyAndRefreshAdminSession(
    makeCookieReq({ access_token: 'old-jwt', refresh_token: 'ref-old' }),
    rotatingClient,
    'admin@example.com',
  );
  assert.equal(rotated.email, 'admin@example.com');
  assert.ok(rotated.setCookieHeader);
  assert.ok(rotated.refreshedCookieValue);
  assert.match(rotated.setCookieHeader, /HttpOnly; Secure; SameSite=Lax; Max-Age=2592000/);

  const updatedCookie = withUpdatedCookieHeader('other=1; sb-demo-auth-token=stale', rotated.cookieName, rotated.refreshedCookieValue);
  const parsed = extractSessionTokens(new Request('https://example.invalid/api/admin/queue', { headers: { cookie: updatedCookie } }));
  assert.equal(parsed.accessToken, 'new-jwt');
  assert.equal(parsed.refreshToken, 'ref-new');

  // 3. Revoked refresh_token fails closed and clears cookie.
  const revokedClient: SupabaseAuthClientLike = {
    auth: {
      async getUser() { return { data: { user: null }, error: new Error('expired') }; },
      async refreshSession() { return { data: { session: null, user: null }, error: new Error('revoked') }; },
    },
  };
  const revoked = await verifyAndRefreshAdminSession(
    makeCookieReq({ access_token: 'old-jwt', refresh_token: 'revoked-ref' }),
    revokedClient,
    'admin@example.com',
  );
  assert.equal(revoked.email, null);
  assert.equal(revoked.clearCookie, true);
  assert.match(String(revoked.setCookieHeader), /Max-Age=0/);

  // 4. Refreshed session for non-admin user is rejected and cleared.
  const nonAdminClient: SupabaseAuthClientLike = {
    auth: {
      async getUser() { return { data: { user: null }, error: new Error('expired') }; },
      async refreshSession() {
        return {
          data: {
            session: { access_token: 'other-jwt', refresh_token: 'other-ref', user: { email: 'intruder@example.com' } },
            user: { email: 'intruder@example.com' },
          },
          error: null,
        };
      },
    },
  };
  const intruder = await verifyAndRefreshAdminSession(
    makeCookieReq({ access_token: 'old-jwt', refresh_token: 'ref-other' }),
    nonAdminClient,
    'admin@example.com',
  );
  assert.equal(intruder.email, null);
  assert.equal(intruder.clearCookie, true);
  assert.match(String(intruder.setCookieHeader), /Max-Age=0/);
});

test('concurrent and immediate follow-up refreshes deduplicate without revoking the rotated cookie', async () => {
  let refreshCalls = 0;
  const concurrentClient: SupabaseAuthClientLike = {
    auth: {
      async getUser() { return { data: { user: null }, error: new Error('expired') }; },
      async refreshSession({ refresh_token }) {
        refreshCalls += 1;
        await new Promise((resolve) => setTimeout(resolve, 15));
        assert.equal(refresh_token, 'ref-concurrent-1');
        return {
          data: {
            session: { access_token: 'jwt-2', refresh_token: 'ref-concurrent-2', user: { email: 'admin@example.com' } },
            user: { email: 'admin@example.com' },
          },
          error: null,
        };
      },
    },
  };
  const makeReq = () => new Request('https://example.invalid/admin', {
    headers: {
      cookie: `sb-demo-auth-token=${encodeURIComponent(JSON.stringify({ access_token: 'jwt-1', refresh_token: 'ref-concurrent-1' }))}`,
    },
  });

  const [first, second] = await Promise.all([
    verifyAndRefreshAdminSession(makeReq(), concurrentClient, 'admin@example.com'),
    verifyAndRefreshAdminSession(makeReq(), concurrentClient, 'admin@example.com'),
  ]);
  assert.equal(refreshCalls, 1);
  assert.equal(first.email, 'admin@example.com');
  assert.equal(second.email, 'admin@example.com');
  assert.equal(first.clearCookie, undefined);
  assert.equal(second.clearCookie, undefined);
  assert.match(String(first.setCookieHeader), /Max-Age=2592000/);

  const immediateFollowUp = await verifyAndRefreshAdminSession(makeReq(), concurrentClient, 'admin@example.com');
  assert.equal(refreshCalls, 1);
  assert.equal(immediateFollowUp.email, 'admin@example.com');
  assert.equal(immediateFollowUp.setCookieHeader, first.setCookieHeader);
});

test('transient refresh errors fail closed without wiping the persistent HttpOnly cookie', async () => {
  const transientClient: SupabaseAuthClientLike = {
    auth: {
      async getUser() { return { data: { user: null }, error: new Error('expired') }; },
      async refreshSession() {
        const err = Object.assign(new Error('Service unavailable'), { status: 503, name: 'AuthRetryableFetchError' });
        return { data: { session: null, user: null }, error: err };
      },
    },
  };
  const req = new Request('https://example.invalid/admin', {
    headers: {
      cookie: `sb-demo-auth-token=${encodeURIComponent(JSON.stringify({ access_token: 'jwt-1', refresh_token: 'ref-transient' }))}`,
    },
  });
  const res = await verifyAndRefreshAdminSession(req, transientClient, 'admin@example.com');
  assert.equal(res.email, null);
  assert.equal(res.clearCookie, undefined);
  assert.equal(res.setCookieHeader, undefined);

  const throwingClient: SupabaseAuthClientLike = {
    auth: {
      async getUser() { return { data: { user: null }, error: new Error('expired') }; },
      async refreshSession() { throw new Error('network timeout'); },
    },
  };
  const req2 = new Request('https://example.invalid/admin', {
    headers: {
      cookie: `sb-demo-auth-token=${encodeURIComponent(JSON.stringify({ access_token: 'jwt-1', refresh_token: 'ref-throw' }))}`,
    },
  });
  const res2 = await verifyAndRefreshAdminSession(req2, throwingClient, 'admin@example.com');
  assert.equal(res2.email, null);
  assert.equal(res2.clearCookie, undefined);
  assert.equal(res2.setCookieHeader, undefined);
});

test('session route GET fails closed and admin-login supports password auth without localStorage token drift', async () => {
  const { GET } = await import('../src/app/api/admin/session/route');
  const unauthRes = await GET(new Request('https://example.invalid/api/admin/session'));
  assert.equal(unauthRes.status, 401);
  assert.equal(unauthRes.headers.get('cache-control'), 'no-store, max-age=0');

  const loginSource = await readFile(new URL('../src/components/admin-login.tsx', import.meta.url), 'utf8');
  assert.match(loginSource, /signInWithPassword/);
  assert.match(loginSource, /resetPasswordForEmail/);
  assert.match(loginSource, /updateUser/);
  assert.match(loginSource, /persistSession:\s*false/);
  assert.match(loginSource, /autoRefreshToken:\s*false/);
  assert.doesNotMatch(loginSource, /SUPABASE_|SERVICE_ROLE|API_KEY/);
});
