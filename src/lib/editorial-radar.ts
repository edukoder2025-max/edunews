import { createGdeltProvider, type GdeltProviderOptions } from './gdelt';
import { parseRss } from './rss';
import { normalizeProviderRecords, type HeadlineProvider } from './source-provider';
import type { EditorialGenerationInput } from './editorial-generation';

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

export const GDELT_DEFAULT_QUERIES: readonly string[] = [
  'sourcelang:spa (transparencia OR presupuesto OR licitacion OR auditoria)',
  'sourcelang:spa (desinformacion OR verificacion OR periodismo OR medios)',
];

const MAX_RSS_BYTES = 1_000_000;

async function fetchRssXml(feedUrl: string, fetcher: typeof fetch = fetch): Promise<string> {
  const url = new URL(feedUrl);
  if (url.protocol !== 'https:') throw new Error('Radar RSS feed must use HTTPS');
  const response = await fetcher(url, {
    method: 'GET',
    cache: 'no-store',
    redirect: 'error',
    signal: AbortSignal.timeout(10_000),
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
  };
}

/**
 * Collects headline/URL metadata from GDELT DOC 2.0 and verified HTTPS RSS feeds.
 * Never fetches article bodies and always attributes GDELT candidates explicitly to GDELT Project.
 */
export async function discoverEditorialRadarTopics(options: DiscoverRadarOptions = {}): Promise<DiscoverRadarResult> {
  const fetcher = options.fetcher ?? fetch;
  const maxPerGdeltQuery = Math.min(Math.max(1, options.maxPerGdeltQuery ?? 12), 50);
  const maxPerRssFeed = Math.min(Math.max(1, options.maxPerRssFeed ?? 5), 25);
  const maxTotal = Math.min(Math.max(1, options.maxTotal ?? 24), 100);
  const rssSources = options.rssSources ?? RADAR_RSS_SOURCES;

  const providers: readonly HeadlineProvider[] = options.gdeltProviders ?? (options.gdeltQueries ?? GDELT_DEFAULT_QUERIES)
    .map((query) => createGdeltProvider({ query, maxRecords: maxPerGdeltQuery, fetchImpl: fetcher } satisfies GdeltProviderOptions));

  const seenUrls = new Set<string>();
  const seenHashes = new Set<string>();
  const gdeltCandidates: RadarCandidate[] = [];
  const rssCandidates: RadarCandidate[] = [];
  let errors = 0;

  for (const provider of providers) {
    try {
      const raw = await provider.discover();
      const normalized = normalizeProviderRecords(raw);
      for (const item of normalized) {
        if (!item.sourceUrl.startsWith('https://')) continue;
        if (seenUrls.has(item.sourceUrl) || seenHashes.has(item.sha256)) continue;
        seenUrls.add(item.sourceUrl);
        seenHashes.add(item.sha256);
        gdeltCandidates.push({
          id: `gdelt-${item.sha256.slice(0, 12)}`,
          origin: 'gdelt',
          publisher: item.publisher,
          title: item.title,
          sourceUrl: item.sourceUrl,
          observedAt: item.providerObservedAt ?? item.publishedAt,
          language: item.language,
          sha256: item.sha256,
          attributionName: GDELT_ATTRIBUTION_NAME,
          attributionUrl: GDELT_ATTRIBUTION_URL,
        });
      }
    } catch {
      errors += 1;
    }
  }

  for (const source of rssSources) {
    try {
      const xml = await fetchRssXml(source.feedUrl, fetcher);
      const parsed = parseRss(xml).slice(0, maxPerRssFeed);
      for (const item of parsed) {
        if (!item.sourceUrl.startsWith('https://')) continue;
        if (seenUrls.has(item.sourceUrl) || seenHashes.has(item.sha256)) continue;
        seenUrls.add(item.sourceUrl);
        seenHashes.add(item.sha256);
        rssCandidates.push({
          id: `rss-${item.sha256.slice(0, 12)}`,
          origin: 'rss',
          publisher: source.name,
          title: item.title,
          sourceUrl: item.sourceUrl,
          observedAt: item.publishedAt,
          language: 'Spanish',
          sha256: item.sha256,
          attributionName: source.name,
          attributionUrl: source.feedUrl,
        });
      }
    } catch {
      errors += 1;
    }
  }

  // Interleave GDELT and RSS items so both discovery channels appear prominently.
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
    },
  };
}

/**
 * Builds an EditorialGenerationInput from a discovered candidate.
 * Whenever origin === 'gdelt', GDELT Project is explicitly included in primaryEvidence so
 * the generated draft and public report always cite GDELT.
 */
export function buildRadarGenerationInput(
  candidate: RadarCandidate,
  checkedAt = new Date().toISOString(),
): EditorialGenerationInput {
  const safeCheckedAt = Number.isNaN(Date.parse(checkedAt)) || Date.parse(checkedAt) > Date.now()
    ? new Date(Date.now() - 1_000).toISOString()
    : checkedAt;

  const radarSignals: EditorialGenerationInput['radarSignals'] = [{
    title: candidate.title.slice(0, 300),
    outlet: candidate.publisher.slice(0, 120),
    url: candidate.sourceUrl,
    ...(candidate.observedAt ? { publishedAt: candidate.observedAt } : {}),
  }];

  const primaryEvidence: EditorialGenerationInput['primaryEvidence'] = [];
  if (candidate.origin === 'gdelt') {
    primaryEvidence.push({
      id: 'gdelt-project',
      outlet: GDELT_ATTRIBUTION_NAME,
      url: GDELT_ATTRIBUTION_URL,
      checkedAt: safeCheckedAt,
      verifiedFacts: [
        `El índice abierto GDELT Project registró este enlace del dominio ${candidate.publisher} en su flujo de monitoreo global.`,
        'GDELT provee metadatos de descubrimiento (medio, fecha de observación y URL) sin incluir el texto completo del artículo.',
      ],
    });
  }

  primaryEvidence.push({
    id: 'primary-1',
    outlet: candidate.publisher.slice(0, 120),
    url: candidate.sourceUrl,
    checkedAt: safeCheckedAt,
    verifiedFacts: [
      `Se registró la URL de referencia publicada bajo el dominio ${candidate.publisher} para contraste editorial.`,
      'El contenido íntegro del documento o cobertura requiere verificación humana directa antes de cualquier publicación.',
    ],
  });

  return {
    topic: `Encuadre informativo sobre: ${candidate.title}`.slice(0, 240),
    radarSignals,
    primaryEvidence,
  };
}
