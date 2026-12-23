import { createGdeltProvider, GdeltRateLimitError, type GdeltProviderOptions } from './gdelt';
import { parseRss } from './rss';
import { normalizeProviderRecords, type HeadlineProvider, type NormalizedProviderHeadline } from './source-provider';
import { sanitizeSourceUrl, type FuenteNota } from './editorial-schemas';

export type DiscoveryOrigin = 'gdelt' | 'rss';

export interface RadarRssSource {
  name: string;
  slug: string;
  country: string;
  feedUrl: string;
  kind: 'media' | 'factcheck' | 'institutional';
}

export interface RadarCandidate {
  id: string;
  origin: DiscoveryOrigin;
  publisher: string;
  title: string;
  sourceUrl: string;
  observedAt: string | null;
  language: string | null;
  sha256: string;
  attributionName: string;
  attributionUrl: string | null;
}

export const GDELT_ATTRIBUTION_NAME = 'GDELT Project (GDELT DOC 2.0)';
export const GDELT_ATTRIBUTION_URL = 'https://www.gdeltproject.org/';

/** Verified HTTPS Spanish-language media, fact-checking, and public-interest RSS feeds.
 * Used strictly as headline/URL discovery metadata; article bodies are never fetched or stored.
 */
export const RADAR_RSS_SOURCES: readonly RadarRssSource[] = [
  { name: 'Página/12', slug: 'pagina-12', country: 'AR', feedUrl: 'https://www.pagina12.com.ar/arc/outboundfeeds/rss/portada', kind: 'media' },
  { name: 'Perfil', slug: 'perfil', country: 'AR', feedUrl: 'https://www.perfil.com/feed', kind: 'media' },
  { name: 'Chequeado', slug: 'chequeado', country: 'AR', feedUrl: 'https://chequeado.com/feed/', kind: 'factcheck' },
  { name: 'EL PAÍS', slug: 'el-pais', country: 'ES', feedUrl: 'https://feeds.elpais.com/mrss-s/pages/ep/site/elpais.com/section/internacional/portada', kind: 'media' },
  { name: 'Cinco Días', slug: 'cinco-dias', country: 'ES', feedUrl: 'https://feeds.elpais.com/mrss-s/pages/ep/site/cincodias.elpais.com/portada', kind: 'media' },
  { name: 'elDiario.es', slug: 'eldiario-es', country: 'ES', feedUrl: 'https://www.eldiario.es/rss/', kind: 'media' },
  { name: 'France 24 Español', slug: 'france24-es', country: 'FR', feedUrl: 'https://www.france24.com/es/rss', kind: 'media' },
  { name: 'CIPER Chile', slug: 'ciper-chile', country: 'CL', feedUrl: 'https://www.ciperchile.cl/feed/', kind: 'factcheck' },
  { name: 'OjoPúblico', slug: 'ojo-publico', country: 'PE', feedUrl: 'https://ojo-publico.com/rss.xml', kind: 'factcheck' },
];

/** Single combined query so default discovery triggers only 1 GDELT request (limit: 1 req / 5 s). */
export const GDELT_DEFAULT_QUERIES: readonly string[] = [
  'sourcelang:spanish (transparencia OR presupuesto OR licitacion OR auditoria OR desinformacion OR verificacion)',
];

const GDELT_CACHE_TTL_MS = 60_000;
const gdeltQueryCache = new Map<string, { expiresAt: number; records: NormalizedProviderHeadline[] }>();

/**
 * Builds valid GDELT DOC 2.0 search syntax:
 * parentheses are used ONLY around multi-term OR clauses (never around a single term).
 */
export function buildGdeltSearchQuery(customQuery?: string): string {
  const raw = (customQuery ?? '')
    .replace(/[\u0000-\u001f\u007f"()]+/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
  if (!raw) return GDELT_DEFAULT_QUERIES[0]!;

  if (/\bOR\b/i.test(raw)) {
    const terms = raw
      .split(/\s+\bOR\b\s+/i)
      .map((term) => term.trim())
      .filter(Boolean);
    if (terms.length >= 2) {
      return `sourcelang:spanish (${terms.join(' OR ')})`;
    }
    return terms.length === 1 ? `sourcelang:spanish ${terms[0]}` : GDELT_DEFAULT_QUERIES[0]!;
  }

  return `sourcelang:spanish ${raw}`;
}

function normalizeForMatch(value: string): string {
  return value.toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '');
}

function extractSearchTokens(searchQuery?: string): string[] {
  if (!searchQuery?.trim()) return [];
  const raw = normalizeForMatch(searchQuery);
  return raw
    .split(/[^a-z0-9]+/)
    .filter((token) => token.length >= 3 && token !== 'and' && token !== 'not');
}

function classifyGdeltError(error: unknown): string {
  if (error instanceof GdeltRateLimitError) {
    return 'GDELT limitó las consultas temporalmente (HTTP 429 · máximo 1 cada 5 s). Reintentá en unos segundos.';
  }
  const msg = error instanceof Error ? `${error.name} ${error.message}` : '';
  if (/429/.test(msg)) {
    return 'GDELT limitó las consultas temporalmente (HTTP 429 · máximo 1 cada 5 s). Reintentá en unos segundos.';
  }
  if (/AbortError|TimeoutError|timed? ?out/i.test(msg)) {
    return 'GDELT no respondió dentro del tiempo límite (8 s). Reintentá o acotá el filtro.';
  }
  return 'GDELT no devolvió resultados válidos en este intento.';
}

const MAX_RSS_BYTES = 1_000_000;

async function fetchRssXml(feedUrl: string, fetcher: typeof fetch = fetch): Promise<string> {
  const url = new URL(feedUrl);
  if (url.protocol !== 'https:') throw new Error('Radar RSS feed must use HTTPS');
  const response = await fetcher(url, {
    method: 'GET',
    cache: 'no-store',
    redirect: 'error',
    signal: AbortSignal.timeout(5_000),
    headers: {
      Accept: 'application/rss+xml, application/atom+xml, application/xml, text/xml;q=0.9',
      'User-Agent': 'ElIronicoEditorialRadar/1.0',
    },
  });
  if (!response.ok) throw new Error(`RSS status ${response.status}`);
  const declared = Number(response.headers.get('content-length') || 0);
  if (declared > MAX_RSS_BYTES) throw new Error('RSS document exceeds 1 MB limit');
  if (!response.body) throw new Error('RSS response has no body');

  const reader = response.body.getReader();
  const chunks: Uint8Array[] = [];
  let total = 0;
  try {
    while (true) {
      const { done, value } = await reader.read();
      if (done) break;
      total += value.byteLength;
      if (total > MAX_RSS_BYTES) {
        await reader.cancel();
        throw new Error('RSS document exceeds 1 MB limit');
      }
      chunks.push(value);
    }
  } finally {
    reader.releaseLock();
  }
  return new TextDecoder('utf-8', { fatal: true }).decode(Buffer.concat(chunks));
}

export interface DiscoverRadarOptions {
  fetcher?: typeof fetch;
  gdeltQueries?: readonly string[];
  gdeltProviders?: readonly HeadlineProvider[];
  rssSources?: readonly RadarRssSource[];
  searchQuery?: string;
  timespan?: string;
  sleeper?: (ms: number) => Promise<void>;
  maxPerGdeltQuery?: number;
  maxPerRssFeed?: number;
  maxTotal?: number;
}

export interface DiscoverRadarResult {
  candidates: RadarCandidate[];
  stats: {
    gdeltCount: number;
    rssCount: number;
    errors: number;
    gdeltError: string | null;
  };
}

/**
 * Collects headline/URL metadata from GDELT DOC 2.0 and verified HTTPS RSS feeds.
 * Used exclusively to discover coverage to analyze — never as fuente_primaria.
 */
export async function discoverEditorialRadarTopics(options: DiscoverRadarOptions = {}): Promise<DiscoverRadarResult> {
  const fetcher = options.fetcher ?? fetch;
  const maxPerGdeltQuery = Math.min(Math.max(1, options.maxPerGdeltQuery ?? 15), 50);
  const maxPerRssFeed = Math.min(Math.max(1, options.maxPerRssFeed ?? 5), 25);
  const maxTotal = Math.min(Math.max(1, options.maxTotal ?? 24), 100);
  const rssSources = options.rssSources ?? RADAR_RSS_SOURCES;
  const timespan = options.timespan ?? '7d';
  const searchTokens = extractSearchTokens(options.searchQuery);
  const useCache = !options.gdeltProviders && !options.fetcher;

  const queries = options.gdeltQueries ?? GDELT_DEFAULT_QUERIES;
  const providers: readonly HeadlineProvider[] = options.gdeltProviders ?? queries.map((query) =>
    createGdeltProvider({
      query,
      maxRecords: maxPerGdeltQuery,
      timespan,
      sleeper: options.sleeper,
      fetchImpl: fetcher,
    } satisfies GdeltProviderOptions),
  );

  const seenUrls = new Set<string>();
  const seenHashes = new Set<string>();
  const gdeltCandidates: RadarCandidate[] = [];
  const rssCandidates: RadarCandidate[] = [];
  let errors = 0;
  let gdeltError: string | null = null;

  const gdeltTask = Promise.allSettled(
    providers.map(async (provider, idx) => {
      const cacheKey = `${queries[idx] ?? ''}|${maxPerGdeltQuery}|${timespan}`;
      const cached = useCache ? gdeltQueryCache.get(cacheKey) : undefined;
      if (cached && cached.expiresAt > Date.now()) {
        return cached.records;
      }
      const raw = await provider.discover();
      const normalized = normalizeProviderRecords(raw);
      if (useCache) {
        gdeltQueryCache.set(cacheKey, { expiresAt: Date.now() + GDELT_CACHE_TTL_MS, records: normalized });
      }
      return normalized;
    }),
  );

  const rssTask = Promise.allSettled(
    rssSources.map(async (source) => {
      const xml = await fetchRssXml(source.feedUrl, fetcher);
      const parsed = parseRss(xml);
      const matching = searchTokens.length > 0
        ? parsed.filter((item) => {
            const titleNorm = normalizeForMatch(item.title);
            return searchTokens.some((token) => titleNorm.includes(token));
          })
        : parsed;
      return { source, items: matching.slice(0, maxPerRssFeed) };
    }),
  );

  const [gdeltResults, rssResults] = await Promise.all([gdeltTask, rssTask]);

  for (const outcome of gdeltResults) {
    if (outcome.status === 'rejected') {
      errors += 1;
      gdeltError = classifyGdeltError(outcome.reason);
      continue;
    }
    for (const item of outcome.value) {
      const cleanUrl = sanitizeSourceUrl(item.sourceUrl);
      if (!cleanUrl.startsWith('https://')) continue;
      if (seenUrls.has(cleanUrl) || seenHashes.has(item.sha256)) continue;
      seenUrls.add(cleanUrl);
      seenHashes.add(item.sha256);
      gdeltCandidates.push({
        id: `gdelt-${item.sha256.slice(0, 12)}`,
        origin: 'gdelt',
        publisher: item.publisher,
        title: item.title,
        sourceUrl: cleanUrl,
        observedAt: item.providerObservedAt ?? item.publishedAt,
        language: item.language,
        sha256: item.sha256,
        attributionName: GDELT_ATTRIBUTION_NAME,
        attributionUrl: GDELT_ATTRIBUTION_URL,
      });
    }
  }

  for (const outcome of rssResults) {
    if (outcome.status === 'rejected') {
      errors += 1;
      continue;
    }
    const { source, items } = outcome.value;
    for (const item of items) {
      const cleanUrl = sanitizeSourceUrl(item.sourceUrl);
      if (!cleanUrl.startsWith('https://')) continue;
      if (seenUrls.has(cleanUrl) || seenHashes.has(item.sha256)) continue;
      seenUrls.add(cleanUrl);
      seenHashes.add(item.sha256);
      rssCandidates.push({
        id: `rss-${item.sha256.slice(0, 12)}`,
        origin: 'rss',
        publisher: source.name,
        title: item.title,
        sourceUrl: cleanUrl,
        observedAt: item.publishedAt,
        language: 'Spanish',
        sha256: item.sha256,
        attributionName: source.name,
        attributionUrl: source.feedUrl,
      });
    }
  }

  const combined: RadarCandidate[] = [];
  const maxLen = Math.max(gdeltCandidates.length, rssCandidates.length);
  for (let i = 0; i < maxLen && combined.length < maxTotal; i += 1) {
    if (i < gdeltCandidates.length && combined.length < maxTotal) combined.push(gdeltCandidates[i]);
    if (i < rssCandidates.length && combined.length < maxTotal) combined.push(rssCandidates[i]);
  }

  return {
    candidates: combined,
    stats: {
      gdeltCount: combined.filter((item) => item.origin === 'gdelt').length,
      rssCount: combined.filter((item) => item.origin === 'rss').length,
      errors,
      gdeltError,
    },
  };
}

function isoDateOnly(raw: string | null): string {
  if (raw) {
    const parsed = new Date(raw);
    if (!Number.isNaN(parsed.getTime())) return parsed.toISOString().slice(0, 10);
  }
  return new Date().toISOString().slice(0, 10);
}

/**
 * Converts a radar discovery candidate into unreviewed source templates for the editor form.
 * Media links are always classified as `cobertura_analizada` (never `fuente_primaria`),
 * and GDELT is added strictly as `contexto` when the candidate came from GDELT.
 */
export function buildCoverageSourceFromCandidate(candidate: RadarCandidate): FuenteNota[] {
  const fecha = isoDateOnly(candidate.observedAt);
  const sources: FuenteNota[] = [
    {
      url: sanitizeSourceUrl(candidate.sourceUrl),
      clase: 'cobertura_analizada',
      titulo_corto: candidate.title.trim().slice(0, 120) || 'Cobertura detectada',
      organismo_o_medio: candidate.publisher.trim().slice(0, 120) || 'Medio sin especificar',
      fecha_documento: fecha,
      revisada_por: null,
      revisada_en: null,
    },
  ];
  if (candidate.origin === 'gdelt') {
    sources.push({
      url: GDELT_ATTRIBUTION_URL,
      clase: 'contexto',
      titulo_corto: 'Descubrimiento de cobertura en índice abierto GDELT DOC 2.0',
      organismo_o_medio: GDELT_ATTRIBUTION_NAME,
      fecha_documento: fecha,
      revisada_por: null,
      revisada_en: null,
    });
  }
  return sources;
}
