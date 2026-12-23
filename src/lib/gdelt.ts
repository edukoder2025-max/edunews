import { z } from 'zod';
import type { HeadlineProvider } from './source-provider';

const GDELT_API = 'https://api.gdeltproject.org/api/v2/doc/doc';
const MAX_RESPONSE_BYTES = 1_000_000;
const GdeltArticleSchema = z.object({
  url: z.string().url().max(2048).refine((value) => {
    try {
      const url = new URL(value);
      return (url.protocol === 'https:' || url.protocol === 'http:') && !url.username && !url.password;
    } catch {
      return false;
    }
  }),
  title: z.string().trim().min(1).max(500),
  domain: z.string().trim().min(1).max(120),
  seendate: z.string().regex(/^\d{8}T\d{6}Z$/).optional(),
  language: z.string().trim().min(2).max(35).optional(),
  sourcecountry: z.string().trim().min(2).max(80).optional(),
}).passthrough().refine((article) => {
  // Exclude records carrying article text; unknown non-text fields such as images are ignored.
  const raw = article as Record<string, unknown>;
  return !['body', 'content', 'description', 'excerpt', 'summary', 'text'].some((key) => Object.hasOwn(raw, key));
}, 'GDELT records containing article text are not eligible');

const GdeltResponseSchema = z.object({ articles: z.array(z.unknown()).max(250) });

export interface GdeltProviderOptions {
  /** Explicit topic/search expression, e.g. a user-reviewed project-specific query. */
  query: string;
  /** Upper bound is restricted to GDELT's documented 250-record API maximum. */
  maxRecords?: number;
  fetchImpl?: typeof fetch;
}

function gdeltDate(value?: string): string | null {
  if (!value) return null;
  const match = /^(\d{4})(\d{2})(\d{2})T(\d{2})(\d{2})(\d{2})Z$/.exec(value);
  if (!match) return null;
  const [, year, month, day, hour, minute, second] = match;
  const iso = `${year}-${month}-${day}T${hour}:${minute}:${second}.000Z`;
  return Number.isNaN(Date.parse(iso)) ? null : iso;
}

async function boundedJson(response: Response): Promise<unknown> {
  if (!response.ok) throw new Error(`GDELT request failed with status ${response.status}`);
  const declaredLength = Number(response.headers.get('content-length') || 0);
  if (declaredLength > MAX_RESPONSE_BYTES) throw new Error('GDELT response exceeds the 1 MB limit');
  if (!response.body) throw new Error('GDELT response has no body');

  const reader = response.body.getReader();
  const chunks: Uint8Array[] = [];
  let size = 0;
  try {
    while (true) {
      const { done, value } = await reader.read();
      if (done) break;
      size += value.byteLength;
      if (size > MAX_RESPONSE_BYTES) {
        await reader.cancel();
        throw new Error('GDELT response exceeds the 1 MB limit');
      }
      chunks.push(value);
    }
  } finally {
    reader.releaseLock();
  }
  return JSON.parse(new TextDecoder('utf-8', { fatal: true }).decode(Buffer.concat(chunks)));
}

/**
 * GDELT DOC adapter. It requests only ArticleList JSON and emits headline-level
 * metadata; it never requests or stores article bodies. Construction does not
 * make a network request: discover() must be explicitly called by a future,
 * separately authorized ingestion path.
 */
export function createGdeltProvider(options: GdeltProviderOptions): HeadlineProvider {
  const query = options.query.trim();
  if (!query || query.length > 400) throw new Error('GDELT query must be 1–400 characters');
  const maxRecords = options.maxRecords ?? 50;
  if (!Number.isInteger(maxRecords) || maxRecords < 1 || maxRecords > 250) {
    throw new Error('GDELT maxRecords must be between 1 and 250');
  }
  const fetchImpl = options.fetchImpl ?? fetch;

  return {
    id: 'gdelt-doc',
    async discover(signal?: AbortSignal): Promise<unknown[]> {
      const url = new URL(GDELT_API);
      url.searchParams.set('query', query);
      url.searchParams.set('mode', 'artlist');
      url.searchParams.set('format', 'json');
      url.searchParams.set('sort', 'datedesc');
      url.searchParams.set('maxrecords', String(maxRecords));

      const response = await fetchImpl(url, {
        method: 'GET',
        cache: 'no-store',
        redirect: 'error',
        signal: signal ?? AbortSignal.timeout(12_000),
        headers: { Accept: 'application/json' },
      });
      const payload = GdeltResponseSchema.parse(await boundedJson(response));

      return payload.articles.flatMap((raw) => {
        const parsed = GdeltArticleSchema.safeParse(raw);
        if (!parsed.success) return [];
        const article = parsed.data;
        return [{
          providerId: 'gdelt-doc',
          providerRecordId: null,
          publisher: article.domain,
          title: article.title,
          sourceUrl: article.url,
          // GDELT's seendate is when it observed the URL, not the publisher's publication timestamp.
          publishedAt: null,
          providerObservedAt: gdeltDate(article.seendate),
          language: article.language ?? null,
        }];
      });
    },
  };
}
