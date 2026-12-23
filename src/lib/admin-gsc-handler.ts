import { requireAdmin } from './admin-auth';
import {
  WEBMASTERS_SCOPE,
  deleteGscSitemap,
  fetchGoogleAccessToken,
  inspectGscUrl,
  isAllowedInspectionUrl,
  listGscSitemaps,
  listGscSites,
  parseGoogleServiceAccount,
  pickBestGscSiteUrl,
  resolveCanonicalSitemapUrl,
  resolveGscSiteUrl,
  sanitizeDetail,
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

function safeExceptionDetail(error: unknown): string {
  if (error instanceof Error && error.message) {
    return sanitizeDetail(error.message);
  }
  return 'Error inesperado al contactar Google Search Console.';
}

async function runWithSiteFallback<T extends { ok: boolean; status: number; detail?: string }>(
  initialSiteUrl: string,
  token: string,
  fetchImpl: typeof fetch,
  operation: (siteUrl: string) => Promise<T>,
): Promise<{ result: T; siteUrl: string; availableSites?: string[] }> {
  const first = await operation(initialSiteUrl);
  if (first.ok || (first.status !== 403 && first.status !== 404)) {
    return { result: first, siteUrl: initialSiteUrl };
  }

  const sitesRes = await listGscSites(token, fetchImpl);
  if (!sitesRes.ok) {
    return { result: first, siteUrl: initialSiteUrl };
  }
  const availableSites = sitesRes.sites.map((s) => s.siteUrl);
  const candidate = pickBestGscSiteUrl(initialSiteUrl, sitesRes.sites);
  if (!candidate || candidate === initialSiteUrl) {
    return { result: first, siteUrl: initialSiteUrl, availableSites };
  }
  const retried = await operation(candidate);
  return { result: retried, siteUrl: candidate, availableSites };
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

  const initialSiteUrl = resolveGscSiteUrl(env);
  const sitemapUrl = resolveCanonicalSitemapUrl(env);
  const fetchImpl = deps?.fetchImpl ?? fetch;
  const getToken = deps?.getToken ?? fetchGoogleAccessToken;

  try {
    const token = await getToken(account, WEBMASTERS_SCOPE, fetchImpl);
    const { result, siteUrl, availableSites } = await runWithSiteFallback(
      initialSiteUrl,
      token,
      fetchImpl,
      (targetSite) => listGscSitemaps(targetSite, token, fetchImpl),
    );
    if (!result.ok) {
      const detail = result.detail ?? `HTTP ${result.status}`;
      console.error('[admin-gsc] list_sitemaps failed:', detail, 'site:', siteUrl);
      return json({
        ok: false,
        error: 'search_console_request_failed',
        status: result.status,
        detail,
        siteUrl,
        ...(availableSites ? { availableSites } : {}),
      }, 502);
    }
    return json({ ok: true, configured: true, siteUrl, sitemapUrl, sitemaps: result.sitemaps });
  } catch (error) {
    const detail = safeExceptionDetail(error);
    console.error('[admin-gsc] unavailable:', detail);
    return json({ ok: false, error: 'search_console_unavailable', detail, siteUrl: initialSiteUrl }, 503);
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
  const initialSiteUrl = resolveGscSiteUrl(env);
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
      const { result, siteUrl, availableSites } = await runWithSiteFallback(
        initialSiteUrl,
        token,
        fetchImpl,
        (targetSite) => submitGscSitemap(targetSite, canonicalSitemap, token, fetchImpl),
      );
      if (!result.ok) {
        const detail = result.detail ?? `HTTP ${result.status}`;
        console.error('[admin-gsc] submit_sitemap failed:', detail, 'site:', siteUrl);
        return json({
          ok: false,
          error: 'sitemap_submit_failed',
          status: result.status,
          detail,
          siteUrl,
          ...(availableSites ? { availableSites } : {}),
        }, 502);
      }
      return json({ ok: true, action, siteUrl, sitemapUrl: canonicalSitemap });
    }
    if (action === 'delete_sitemap') {
      const { result, siteUrl, availableSites } = await runWithSiteFallback(
        initialSiteUrl,
        token,
        fetchImpl,
        (targetSite) => deleteGscSitemap(targetSite, targetUrl, token, fetchImpl),
      );
      if (!result.ok) {
        const detail = result.detail ?? `HTTP ${result.status}`;
        console.error('[admin-gsc] delete_sitemap failed:', detail, 'site:', siteUrl);
        return json({
          ok: false,
          error: 'sitemap_delete_failed',
          status: result.status,
          detail,
          siteUrl,
          ...(availableSites ? { availableSites } : {}),
        }, 502);
      }
      return json({ ok: true, action, siteUrl, sitemapUrl: targetUrl });
    }
    const { result, siteUrl, availableSites } = await runWithSiteFallback(
      initialSiteUrl,
      token,
      fetchImpl,
      (targetSite) => inspectGscUrl(targetSite, targetUrl, token, fetchImpl),
    );
    if (!result.ok) {
      const detail = result.detail ?? `HTTP ${result.status}`;
      console.error('[admin-gsc] inspect_url failed:', detail, 'site:', siteUrl);
      return json({
        ok: false,
        error: 'url_inspection_failed',
        status: result.status,
        detail,
        siteUrl,
        ...(availableSites ? { availableSites } : {}),
      }, 502);
    }
    return json({ ok: true, action, siteUrl, url: targetUrl, inspection: result.inspection });
  } catch (error) {
    const detail = safeExceptionDetail(error);
    console.error('[admin-gsc] unavailable:', detail);
    return json({ ok: false, error: 'search_console_unavailable', detail, siteUrl: initialSiteUrl }, 503);
  }
}
