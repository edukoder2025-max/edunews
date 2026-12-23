import { createSign } from 'node:crypto';

export const WEBMASTERS_SCOPE = 'https://www.googleapis.com/auth/webmasters';
const DEFAULT_TOKEN_URI = 'https://oauth2.googleapis.com/token';
const DEFAULT_CANONICAL_ORIGIN = 'https://elironico.com';

export interface GoogleServiceAccount {
  client_email: string;
  private_key: string;
  token_uri: string;
}

export interface GscSiteSummary {
  siteUrl: string;
  permissionLevel: string;
}

export interface GscSitemapSummary {
  path: string;
  lastSubmitted: string | null;
  isPending: boolean;
  errors: number;
  warnings: number;
}

export interface GscInspectionSummary {
  verdict: string | null;
  coverageState: string | null;
  indexingState: string | null;
  lastCrawlTime: string | null;
  googleCanonical: string | null;
  userCanonical: string | null;
}

export function sanitizeDetail(raw: string): string {
  return raw.replace(/[\r\n\t]+/g, ' ').replace(/\s+/g, ' ').trim().slice(0, 180);
}

async function extractGoogleErrorDetail(response: Response): Promise<string> {
  try {
    const text = await response.text();
    if (!text) return `HTTP ${response.status}`;
    const parsed = JSON.parse(text) as {
      error?: { message?: unknown } | string;
      error_description?: unknown;
    };
    const msg = typeof parsed.error === 'string'
      ? parsed.error
      : typeof parsed.error?.message === 'string'
        ? parsed.error.message
        : typeof parsed.error_description === 'string'
          ? parsed.error_description
          : '';
    if (msg) return sanitizeDetail(`HTTP ${response.status}: ${msg}`);
    return `HTTP ${response.status}`;
  } catch {
    return `HTTP ${response.status}`;
  }
}

function base64UrlEncode(value: string): string {
  return Buffer.from(value, 'utf8')
    .toString('base64')
    .replace(/\+/g, '-')
    .replace(/\//g, '_')
    .replace(/=+$/, '');
}

function tryDecodeBase64Json(raw: string): string | null {
  try {
    return Buffer.from(raw.trim(), 'base64').toString('utf8');
  } catch {
    return null;
  }
}

export function parseGoogleServiceAccount(
  env: Record<string, string | undefined> = process.env,
): GoogleServiceAccount | null {
  const candidates: Array<string | null> = [
    env.GOOGLE_SEARCH_CONSOLE_SERVICE_ACCOUNT?.trim() || null,
    env.GOOGLE_SEARCH_CONSOLE_SERVICE_ACCOUNT_BASE64?.trim()
      ? tryDecodeBase64Json(env.GOOGLE_SEARCH_CONSOLE_SERVICE_ACCOUNT_BASE64)
      : null,
    env.GOOGLE_INDEXING_SERVICE_ACCOUNT?.trim() || null,
    env.GOOGLE_INDEXING_SERVICE_ACCOUNT_BASE64?.trim()
      ? tryDecodeBase64Json(env.GOOGLE_INDEXING_SERVICE_ACCOUNT_BASE64)
      : null,
  ];

  for (const raw of candidates) {
    if (!raw) continue;
    try {
      const parsed = JSON.parse(raw) as Record<string, unknown>;
      const clientEmail = typeof parsed.client_email === 'string' ? parsed.client_email.trim() : '';
      const rawKey = typeof parsed.private_key === 'string' ? parsed.private_key : '';
      const privateKey = rawKey.replace(/\\n/g, '\n').trim();
      const rawTokenUri = typeof parsed.token_uri === 'string' && parsed.token_uri.trim()
        ? parsed.token_uri.trim()
        : DEFAULT_TOKEN_URI;
      if (!clientEmail || !privateKey) continue;
      const tokenUrl = new URL(rawTokenUri);
      if (tokenUrl.protocol !== 'https:') continue;
      return {
        client_email: clientEmail,
        private_key: privateKey,
        token_uri: tokenUrl.toString(),
      };
    } catch {
      continue;
    }
  }
  return null;
}

export function isGoogleSearchConsoleConfigured(
  env: Record<string, string | undefined> = process.env,
): boolean {
  return Boolean(parseGoogleServiceAccount(env));
}

function normalizeOrigin(raw: string | undefined): string {
  if (!raw?.trim()) return DEFAULT_CANONICAL_ORIGIN;
  try {
    const parsed = new URL(raw.trim());
    if (parsed.protocol !== 'https:') return DEFAULT_CANONICAL_ORIGIN;
    return parsed.origin;
  } catch {
    return DEFAULT_CANONICAL_ORIGIN;
  }
}

export function resolveGscSiteUrl(
  env: Record<string, string | undefined> = process.env,
): string {
  const configured = env.GOOGLE_SEARCH_CONSOLE_SITE_URL?.trim();
  if (configured) {
    if (configured.startsWith('sc-domain:')) return configured;
    try {
      const parsed = new URL(configured);
      if (parsed.protocol === 'https:') return `${parsed.origin}/`;
    } catch {
      // Fall through to canonical origin.
    }
  }
  return `${normalizeOrigin(env.NEXT_PUBLIC_SITE_URL)}/`;
}

export function resolveCanonicalSitemapUrl(
  env: Record<string, string | undefined> = process.env,
): string {
  return `${normalizeOrigin(env.NEXT_PUBLIC_SITE_URL)}/sitemap.xml`;
}

export function isAllowedInspectionUrl(
  rawUrl: string,
  canonicalOrigin = DEFAULT_CANONICAL_ORIGIN,
): boolean {
  try {
    const candidate = new URL(rawUrl.trim());
    const canonical = new URL(canonicalOrigin);
    if (candidate.protocol !== 'https:') return false;
    const baseHost = canonical.hostname.replace(/^www\./i, '').toLowerCase();
    const candHost = candidate.hostname.toLowerCase();
    return candHost === baseHost || candHost === `www.${baseHost}`;
  } catch {
    return false;
  }
}

export function pickBestGscSiteUrl(
  preferredSiteUrl: string,
  sites: readonly GscSiteSummary[],
): string | null {
  if (sites.length === 0) return null;
  const normalize = (value: string) => value.startsWith('sc-domain:') ? value.toLowerCase() : value.replace(/\/$/, '').toLowerCase() + '/';
  const preferredNorm = normalize(preferredSiteUrl);
  const exact = sites.find((s) => normalize(s.siteUrl) === preferredNorm);
  if (exact) return exact.siteUrl;

  let apexHost = 'elironico.com';
  if (preferredSiteUrl.startsWith('sc-domain:')) {
    apexHost = preferredSiteUrl.slice('sc-domain:'.length).replace(/^www\./i, '').toLowerCase();
  } else {
    try {
      apexHost = new URL(preferredSiteUrl).hostname.replace(/^www\./i, '').toLowerCase();
    } catch {
      // Keep default apexHost.
    }
  }

  const domainProp = sites.find((s) => s.siteUrl.toLowerCase() === `sc-domain:${apexHost}`);
  if (domainProp) return domainProp.siteUrl;
  const apexUrlProp = sites.find((s) => normalize(s.siteUrl) === `https://${apexHost}/`);
  if (apexUrlProp) return apexUrlProp.siteUrl;
  const wwwUrlProp = sites.find((s) => normalize(s.siteUrl) === `https://www.${apexHost}/`);
  if (wwwUrlProp) return wwwUrlProp.siteUrl;
  return null;
}

export async function fetchGoogleAccessToken(
  account: GoogleServiceAccount,
  scope = WEBMASTERS_SCOPE,
  fetchImpl: typeof fetch = fetch,
): Promise<string> {
  const now = Math.floor(Date.now() / 1000);
  const header = base64UrlEncode(JSON.stringify({ alg: 'RS256', typ: 'JWT' }));
  const claims = base64UrlEncode(JSON.stringify({
    iss: account.client_email,
    scope,
    aud: account.token_uri,
    exp: now + 3600,
    iat: now,
  }));
  const unsigned = `${header}.${claims}`;
  const signer = createSign('RSA-SHA256');
  signer.update(unsigned);
  signer.end();
  const signature = signer
    .sign(account.private_key, 'base64')
    .replace(/\+/g, '-')
    .replace(/\//g, '_')
    .replace(/=+$/, '');
  const assertion = `${unsigned}.${signature}`;

  const body = new URLSearchParams({
    grant_type: 'urn:ietf:params:oauth:grant-type:jwt-bearer',
    assertion,
  });

  const response = await fetchImpl(account.token_uri, {
    method: 'POST',
    headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
    body: body.toString(),
  });
  if (!response.ok) {
    const detail = await extractGoogleErrorDetail(response);
    throw new Error(`google_token_error: ${detail}`);
  }
  const data = (await response.json()) as { access_token?: unknown };
  if (typeof data.access_token !== 'string' || !data.access_token) {
    throw new Error('google_token_missing');
  }
  return data.access_token;
}

export async function listGscSites(
  accessToken: string,
  fetchImpl: typeof fetch = fetch,
): Promise<{ ok: boolean; status: number; sites: GscSiteSummary[]; detail?: string }> {
  const response = await fetchImpl('https://www.googleapis.com/webmasters/v3/sites', {
    method: 'GET',
    headers: { Authorization: `Bearer ${accessToken}` },
  });
  if (!response.ok) {
    return {
      ok: false,
      status: response.status,
      sites: [],
      detail: await extractGoogleErrorDetail(response),
    };
  }
  const data = (await response.json().catch(() => ({}))) as {
    siteEntry?: Array<{ siteUrl?: unknown; permissionLevel?: unknown }>;
  };
  const sites = Array.isArray(data.siteEntry)
    ? data.siteEntry
      .filter((entry) => typeof entry.siteUrl === 'string' && entry.siteUrl.length > 0)
      .map((entry) => ({
        siteUrl: entry.siteUrl as string,
        permissionLevel: typeof entry.permissionLevel === 'string' ? entry.permissionLevel : 'unknown',
      }))
    : [];
  return { ok: true, status: response.status, sites };
}

export async function listGscSitemaps(
  siteUrl: string,
  accessToken: string,
  fetchImpl: typeof fetch = fetch,
): Promise<{ ok: boolean; status: number; sitemaps: GscSitemapSummary[]; detail?: string }> {
  const endpoint = `https://www.googleapis.com/webmasters/v3/sites/${encodeURIComponent(siteUrl)}/sitemaps`;
  const response = await fetchImpl(endpoint, {
    method: 'GET',
    headers: { Authorization: `Bearer ${accessToken}` },
  });
  if (!response.ok) {
    return {
      ok: false,
      status: response.status,
      sitemaps: [],
      detail: await extractGoogleErrorDetail(response),
    };
  }
  const data = (await response.json().catch(() => ({}))) as {
    sitemap?: Array<{
      path?: unknown;
      lastSubmitted?: unknown;
      isPending?: unknown;
      errors?: unknown;
      warnings?: unknown;
    }>;
  };
  const sitemaps = Array.isArray(data.sitemap)
    ? data.sitemap
      .filter((entry) => typeof entry.path === 'string' && entry.path.length > 0)
      .map((entry) => ({
        path: entry.path as string,
        lastSubmitted: typeof entry.lastSubmitted === 'string' ? entry.lastSubmitted : null,
        isPending: entry.isPending === true,
        errors: Number(entry.errors ?? 0) || 0,
        warnings: Number(entry.warnings ?? 0) || 0,
      }))
    : [];
  return { ok: true, status: response.status, sitemaps };
}

export async function submitGscSitemap(
  siteUrl: string,
  sitemapUrl: string,
  accessToken: string,
  fetchImpl: typeof fetch = fetch,
): Promise<{ ok: boolean; status: number; detail?: string }> {
  const endpoint = `https://www.googleapis.com/webmasters/v3/sites/${encodeURIComponent(siteUrl)}/sitemaps/${encodeURIComponent(sitemapUrl)}`;
  const response = await fetchImpl(endpoint, {
    method: 'PUT',
    headers: {
      Authorization: `Bearer ${accessToken}`,
      'Content-Type': 'application/xml',
    },
  });
  if (!response.ok) {
    return { ok: false, status: response.status, detail: await extractGoogleErrorDetail(response) };
  }
  return { ok: true, status: response.status };
}

export async function deleteGscSitemap(
  siteUrl: string,
  sitemapUrl: string,
  accessToken: string,
  fetchImpl: typeof fetch = fetch,
): Promise<{ ok: boolean; status: number; detail?: string }> {
  const endpoint = `https://www.googleapis.com/webmasters/v3/sites/${encodeURIComponent(siteUrl)}/sitemaps/${encodeURIComponent(sitemapUrl)}`;
  const response = await fetchImpl(endpoint, {
    method: 'DELETE',
    headers: { Authorization: `Bearer ${accessToken}` },
  });
  if (!response.ok) {
    return { ok: false, status: response.status, detail: await extractGoogleErrorDetail(response) };
  }
  return { ok: true, status: response.status };
}

export async function inspectGscUrl(
  siteUrl: string,
  inspectionUrl: string,
  accessToken: string,
  fetchImpl: typeof fetch = fetch,
): Promise<{ ok: boolean; status: number; inspection: GscInspectionSummary | null; detail?: string }> {
  const endpoint = 'https://searchconsole.googleapis.com/v1/urlInspection/index:inspect';
  const response = await fetchImpl(endpoint, {
    method: 'POST',
    headers: {
      Authorization: `Bearer ${accessToken}`,
      'Content-Type': 'application/json',
    },
    body: JSON.stringify({
      inspectionUrl,
      siteUrl,
      languageCode: 'es',
    }),
  });
  if (!response.ok) {
    return {
      ok: false,
      status: response.status,
      inspection: null,
      detail: await extractGoogleErrorDetail(response),
    };
  }
  const data = (await response.json().catch(() => ({}))) as {
    inspectionResult?: {
      indexStatusResult?: {
        verdict?: unknown;
        coverageState?: unknown;
        indexingState?: unknown;
        lastCrawlTime?: unknown;
        googleCanonical?: unknown;
        userCanonical?: unknown;
      };
    };
  };
  const statusResult = data.inspectionResult?.indexStatusResult;
  return {
    ok: true,
    status: response.status,
    inspection: {
      verdict: typeof statusResult?.verdict === 'string' ? statusResult.verdict : null,
      coverageState: typeof statusResult?.coverageState === 'string' ? statusResult.coverageState : null,
      indexingState: typeof statusResult?.indexingState === 'string' ? statusResult.indexingState : null,
      lastCrawlTime: typeof statusResult?.lastCrawlTime === 'string' ? statusResult.lastCrawlTime : null,
      googleCanonical: typeof statusResult?.googleCanonical === 'string' ? statusResult.googleCanonical : null,
      userCanonical: typeof statusResult?.userCanonical === 'string' ? statusResult.userCanonical : null,
    },
  };
}
