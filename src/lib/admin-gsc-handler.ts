import { requireAdmin } from './admin-auth';
import {
  WEBMASTERS_SCOPE,
  deleteGscSitemap,
  fetchGoogleAccessToken,
  inspectGscUrl,
  isAllowedInspectionUrl,
  listGscSitemaps,
  parseGoogleServiceAccount,
  resolveCanonicalSitemapUrl,
  resolveGscSiteUrl,
  submitGscSitemap,
  type GoogleServiceAccount,
} from './google-search-console';

export interface AdminGscDeps {
  env?: Record<string, string | undefined>;
  requireAdminFn?: (request: Request) => Promise<string | null>;
  getToken?: (account: GoogleServiceAccount, scope: string, fetchImpl: typeof fetch) => Promise<string>;
  fetchImpl?: typeof fetch;
}

function json(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: {
      'content-type': 'application/json; charset=utf-8',
      'cache-control': 'no-store, max-age=0',
      'x-content-type-options': 'nosniff',
    },
  });
}

function canonicalOrigin(env: Record<string, string | undefined>): string {
  const raw = env.NEXT_PUBLIC_SITE_URL?.trim();
  if (raw) {
    try {
      const parsed = new URL(raw);
      if (parsed.protocol === 'https:') return parsed.origin;
    } catch {
      // Fall through.
    }
  }
  return 'https://elironico.com';
}

export async function handleAdminGscGet(
  request: Request,
  deps?: AdminGscDeps,
): Promise<Response> {
  const actor = await (deps?.requireAdminFn ?? requireAdmin)(request);
  if (!actor) return json({ error: 'admin_authentication_required' }, 401);

  const env = deps?.env ?? process.env;
  const account = parseGoogleServiceAccount(env);
  if (!account) return json({ error: 'search_console_not_configured' }, 503);

  const siteUrl = resolveGscSiteUrl(env);
  const sitemapUrl = resolveCanonicalSitemapUrl(env);
  const fetchImpl = deps?.fetchImpl ?? fetch;
  const getToken = deps?.getToken ?? fetchGoogleAccessToken;

  try {
    const token = await getToken(account, WEBMASTERS_SCOPE, fetchImpl);
    const result = await listGscSitemaps(siteUrl, token, fetchImpl);
    if (!result.ok) {
      return json({ ok: false, error: 'search_console_request_failed', status: result.status }, 502);
    }
    return json({ ok: true, configured: true, siteUrl, sitemapUrl, sitemaps: result.sitemaps });
  } catch {
    return json({ ok: false, error: 'search_console_unavailable' }, 503);
  }
}

export async function handleAdminGscPost(
  request: Request,
  deps?: AdminGscDeps,
): Promise<Response> {
  const actor = await (deps?.requireAdminFn ?? requireAdmin)(request);
  if (!actor) return json({ error: 'admin_authentication_required' }, 401);

  const env = deps?.env ?? process.env;
  const account = parseGoogleServiceAccount(env);
  if (!account) return json({ error: 'search_console_not_configured' }, 503);

  let body: unknown;
  try {
    body = await request.json();
  } catch {
    return json({ error: 'invalid_json' }, 400);
  }
  if (!body || typeof body !== 'object' || Array.isArray(body)) {
    return json({ error: 'invalid_payload' }, 400);
  }

  const payload = body as { action?: unknown; sitemapUrl?: unknown; url?: unknown };
  const action = payload.action;
  if (action !== 'submit_sitemap' && action !== 'delete_sitemap' && action !== 'inspect_url') {
    return json({ error: 'invalid_action' }, 400);
  }

  const origin = canonicalOrigin(env);
  const siteUrl = resolveGscSiteUrl(env);
  const canonicalSitemap = resolveCanonicalSitemapUrl(env);

  let targetUrl = canonicalSitemap;
  if (action === 'delete_sitemap') {
    if (typeof payload.sitemapUrl !== 'string' || !isAllowedInspectionUrl(payload.sitemapUrl, origin)) {
      return json({ error: 'invalid_sitemap_url' }, 400);
    }
    targetUrl = payload.sitemapUrl.trim();
  }
  if (action === 'inspect_url') {
    if (typeof payload.url !== 'string' || !isAllowedInspectionUrl(payload.url, origin)) {
      return json({ error: 'invalid_inspection_url' }, 400);
    }
    targetUrl = payload.url.trim();
  }

  const fetchImpl = deps?.fetchImpl ?? fetch;
  const getToken = deps?.getToken ?? fetchGoogleAccessToken;

  try {
    const token = await getToken(account, WEBMASTERS_SCOPE, fetchImpl);
    if (action === 'submit_sitemap') {
      const res = await submitGscSitemap(siteUrl, canonicalSitemap, token, fetchImpl);
      if (!res.ok) return json({ ok: false, error: 'sitemap_submit_failed', status: res.status }, 502);
      return json({ ok: true, action, siteUrl, sitemapUrl: canonicalSitemap });
    }
    if (action === 'delete_sitemap') {
      const res = await deleteGscSitemap(siteUrl, targetUrl, token, fetchImpl);
      if (!res.ok) return json({ ok: false, error: 'sitemap_delete_failed', status: res.status }, 502);
      return json({ ok: true, action, siteUrl, sitemapUrl: targetUrl });
    }
    const res = await inspectGscUrl(siteUrl, targetUrl, token, fetchImpl);
    if (!res.ok) return json({ ok: false, error: 'url_inspection_failed', status: res.status }, 502);
    return json({ ok: true, action, siteUrl, url: targetUrl, inspection: res.inspection });
  } catch {
    return json({ ok: false, error: 'search_console_unavailable' }, 503);
  }
}
