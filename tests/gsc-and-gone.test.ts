import assert from 'node:assert/strict';
import test from 'node:test';
import { NextRequest } from 'next/server';
import { middleware } from '../src/middleware';
import {
  isAllowedInspectionUrl,
  parseGoogleServiceAccount,
  resolveCanonicalSitemapUrl,
  resolveGscSiteUrl,
} from '../src/lib/google-search-console';
import { handleAdminGscGet, handleAdminGscPost } from '../src/lib/admin-gsc-handler';

const fakeAccount = {
  client_email: 'gsc-bot@example.iam.gserviceaccount.com',
  private_key: '-----BEGIN PRIVATE KEY-----\nFAKE\n-----END PRIVATE KEY-----\n',
  token_uri: 'https://oauth2.googleapis.com/token',
};

const gscEnv = {
  GOOGLE_SEARCH_CONSOLE_SERVICE_ACCOUNT: JSON.stringify(fakeAccount),
  GOOGLE_SEARCH_CONSOLE_SITE_URL: 'https://elironico.com',
  NEXT_PUBLIC_SITE_URL: 'https://elironico.com',
};

test('legacy article, category, and search routes return 410 Gone with noindex', async () => {
  const gonePaths = [
    '/noticias/politica/nota-1',
    '/noticias',
    '/news/123',
    '/categoria/economia',
    '/category/mundo',
    '/search?q=test',
  ];
  for (const path of gonePaths) {
    const res = await middleware(new NextRequest(`https://elironico.com${path}`));
    assert.equal(res.status, 410, `${path} should return 410`);
    assert.equal(res.headers.get('x-robots-tag'), 'noindex');
    assert.equal(res.headers.get('cache-control'), 'public, max-age=86400');
    const html = await res.text();
    assert.match(html, /410/);
    assert.doesNotMatch(html, /href=/i);
  }
});

test('GSC helpers parse JSON and base64 accounts and enforce canonical non-www URLs', () => {
  const fromJson = parseGoogleServiceAccount({
    GOOGLE_SEARCH_CONSOLE_SERVICE_ACCOUNT: JSON.stringify(fakeAccount),
  });
  assert.equal(fromJson?.client_email, fakeAccount.client_email);

  const fromBase64 = parseGoogleServiceAccount({
    GOOGLE_SEARCH_CONSOLE_SERVICE_ACCOUNT_BASE64: Buffer.from(JSON.stringify(fakeAccount), 'utf8').toString('base64'),
  });
  assert.equal(fromBase64?.client_email, fakeAccount.client_email);

  assert.equal(parseGoogleServiceAccount({}), null);
  assert.equal(parseGoogleServiceAccount({ GOOGLE_SEARCH_CONSOLE_SERVICE_ACCOUNT: '{bad-json' }), null);

  assert.equal(resolveGscSiteUrl({ GOOGLE_SEARCH_CONSOLE_SITE_URL: 'sc-domain:elironico.com' }), 'sc-domain:elironico.com');
  assert.equal(resolveGscSiteUrl({ GOOGLE_SEARCH_CONSOLE_SITE_URL: 'https://elironico.com' }), 'https://elironico.com/');
  assert.equal(resolveGscSiteUrl({}), 'https://elironico.com/');
  assert.equal(resolveCanonicalSitemapUrl({ NEXT_PUBLIC_SITE_URL: 'https://elironico.com' }), 'https://elironico.com/sitemap.xml');
  assert.equal(resolveCanonicalSitemapUrl({}), 'https://elironico.com/sitemap.xml');

  assert.equal(isAllowedInspectionUrl('https://elironico.com/informes/test', 'https://elironico.com'), true);
  assert.equal(isAllowedInspectionUrl('https://www.elironico.com/sitemap.xml', 'https://elironico.com'), true);
  assert.equal(isAllowedInspectionUrl('http://elironico.com/informes/test', 'https://elironico.com'), false);
  assert.equal(isAllowedInspectionUrl('https://evil.example/sitemap.xml', 'https://elironico.com'), false);
});

test('admin GSC endpoint stays closed without session and handles submit/delete/inspect cleanly', async () => {
  const mwBlocked = await middleware(new NextRequest('https://elironico.com/api/admin/seo/search-console', { method: 'POST' }));
  assert.equal(mwBlocked.status, 401);

  const getDenied = await handleAdminGscGet(
    new Request('https://elironico.com/api/admin/seo/search-console'),
    { env: gscEnv, requireAdminFn: async () => null },
  );
  assert.equal(getDenied.status, 401);

  const postDenied = await handleAdminGscPost(
    new Request('https://elironico.com/api/admin/seo/search-console', { method: 'POST' }),
    { env: gscEnv, requireAdminFn: async () => null },
  );
  assert.equal(postDenied.status, 401);

  const calls: Array<{ url: string; method: string }> = [];
  const fakeFetch: typeof fetch = async (input, init) => {
    const url = String(input);
    const method = init?.method ?? 'GET';
    calls.push({ url, method });
    if (method === 'GET') {
      return Response.json({
        sitemap: [{ path: 'https://elironico.com/sitemap.xml', lastSubmitted: '2026-12-22T00:00:00Z', errors: '0', warnings: '0' }],
      });
    }
    if (method === 'POST' && url.includes('urlInspection')) {
      return Response.json({
        inspectionResult: {
          indexStatusResult: {
            verdict: 'PASS',
            coverageState: 'Submitted and indexed',
            indexingState: 'INDEXING_ALLOWED',
            googleCanonical: 'https://elironico.com/informes/test',
            userCanonical: 'https://elironico.com/informes/test',
          },
        },
      });
    }
    return new Response(null, { status: 204 });
  };

  const sharedDeps = {
    env: gscEnv,
    requireAdminFn: async () => 'admin@example.com',
    getToken: async () => 'fake-token',
    fetchImpl: fakeFetch,
  };

  const listRes = await handleAdminGscGet(new Request('https://elironico.com/api/admin/seo/search-console'), sharedDeps);
  assert.equal(listRes.status, 200);
  const listData = await listRes.json() as { sitemaps: Array<{ path: string }> };
  assert.equal(listData.sitemaps[0]?.path, 'https://elironico.com/sitemap.xml');

  const submitRes = await handleAdminGscPost(
    new Request('https://elironico.com/api/admin/seo/search-console', {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ action: 'submit_sitemap' }),
    }),
    sharedDeps,
  );
  assert.equal(submitRes.status, 200);
  assert.equal(calls.some((c) => c.method === 'PUT' && c.url.includes('sitemaps')), true);

  const badDelete = await handleAdminGscPost(
    new Request('https://elironico.com/api/admin/seo/search-console', {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ action: 'delete_sitemap', sitemapUrl: 'https://evil.example/sitemap.xml' }),
    }),
    sharedDeps,
  );
  assert.equal(badDelete.status, 400);

  const okDelete = await handleAdminGscPost(
    new Request('https://elironico.com/api/admin/seo/search-console', {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ action: 'delete_sitemap', sitemapUrl: 'https://www.elironico.com/sitemap.xml' }),
    }),
    sharedDeps,
  );
  assert.equal(okDelete.status, 200);
  assert.equal(calls.some((c) => c.method === 'DELETE' && c.url.includes('www.elironico.com')), true);

  const inspectRes = await handleAdminGscPost(
    new Request('https://elironico.com/api/admin/seo/search-console', {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ action: 'inspect_url', url: 'https://elironico.com/informes/test' }),
    }),
    sharedDeps,
  );
  assert.equal(inspectRes.status, 200);
  const inspectData = await inspectRes.json() as { inspection: { verdict: string } };
  assert.equal(inspectData.inspection.verdict, 'PASS');
});

test('admin GSC auto-resolves sc-domain property on 403 and returns safe detail without leaking secrets', async () => {
  const attempts: string[] = [];
  const fallbackFetch: typeof fetch = async (input, init) => {
    const url = String(input);
    const method = init?.method ?? 'GET';
    attempts.push(`${method} ${url}`);
    if (method === 'PUT' && url.includes(`/sites/${encodeURIComponent('https://elironico.com/')}/`)) {
      return Response.json({ error: { message: 'User does not have sufficient permission for site' } }, { status: 403 });
    }
    if (method === 'GET' && url.endsWith('/webmasters/v3/sites')) {
      return Response.json({ siteEntry: [{ siteUrl: 'sc-domain:elironico.com', permissionLevel: 'siteOwner' }] });
    }
    if (method === 'PUT' && url.includes(`/sites/${encodeURIComponent('sc-domain:elironico.com')}/`)) {
      return new Response(null, { status: 204 });
    }
    return Response.json({ error: { message: 'Unexpected error' } }, { status: 500 });
  };

  const resolvedRes = await handleAdminGscPost(
    new Request('https://elironico.com/api/admin/seo/search-console', {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ action: 'submit_sitemap' }),
    }),
    {
      env: gscEnv,
      requireAdminFn: async () => 'admin@example.com',
      getToken: async () => 'fake-token',
      fetchImpl: fallbackFetch,
    },
  );
  assert.equal(resolvedRes.status, 200);
  const resolvedBody = await resolvedRes.json() as { siteUrl: string };
  assert.equal(resolvedBody.siteUrl, 'sc-domain:elironico.com');
  assert.equal(attempts.some((entry) => entry.includes('webmasters/v3/sites') && entry.startsWith('GET ')), true);

  const errorRes = await handleAdminGscGet(
    new Request('https://elironico.com/api/admin/seo/search-console'),
    {
      env: gscEnv,
      requireAdminFn: async () => 'admin@example.com',
      getToken: async () => 'fake-token',
      fetchImpl: async () => Response.json({ error: { message: 'Access denied' } }, { status: 403 }),
    },
  );
  assert.equal(errorRes.status, 502);
  const errorText = await errorRes.text();
  assert.match(errorText, /HTTP 403: Access denied/);
  assert.doesNotMatch(errorText, /PRIVATE KEY|fake-token/);
});
