import { createHash } from 'node:crypto';
import { z } from 'zod';

/** Minimal, source-agnostic metadata allowed into the editorial pipeline.
 * Do not add article bodies, summaries, descriptions, or copied excerpts here.
 */
const httpSourceUrl = z.string().url().max(2048).refine((value) => {
  try {
    const url = new URL(value);
    return (url.protocol === 'https:' || url.protocol === 'http:') && !url.username && !url.password;
  } catch {
    return false;
  }
}, 'Source URL must be a credential-free HTTP(S) URL');

export const ProviderRecordSchema = z.object({
  providerId: z.string().trim().min(1).max(80),
  providerRecordId: z.string().trim().min(1).max(240).nullable().optional(),
  publisher: z.string().trim().min(1).max(120),
  title: z.string().trim().min(1).max(500),
  sourceUrl: httpSourceUrl,
  publishedAt: z.string().datetime({ offset: true }).nullable().optional(),
  providerObservedAt: z.string().datetime({ offset: true }).nullable().optional(),
  language: z.string().trim().min(2).max(35).nullable().optional(),
}).strict();

export type ProviderRecord = z.infer<typeof ProviderRecordSchema>;

export interface HeadlineProvider {
  readonly id: string;
  /** Returns metadata only; adapters must not fetch or return article bodies. */
  discover(signal?: AbortSignal): Promise<unknown[]>;
}

export interface NormalizedProviderHeadline {
  providerId: string;
  providerRecordId: string | null;
  publisher: string;
  title: string;
  sourceUrl: string;
  publishedAt: string | null;
  providerObservedAt: string | null;
  language: string | null;
  normalizedTitle: string;
  sha256: string;
}

function normalizeUrl(value: string): string {
  const url = new URL(value);
  if ((url.protocol !== 'https:' && url.protocol !== 'http:') || url.username || url.password) {
    throw new Error('Provider source URL must be a credential-free HTTP(S) URL');
  }
  url.hash = '';
  return url.toString();
}

/** Validates an adapter response, rejects unknown fields (including body text),
 * canonicalizes URLs and deduplicates records by URL + normalized title hash.
 */
export function normalizeProviderRecords(input: unknown[]): NormalizedProviderHeadline[] {
  const seen = new Set<string>();
  const normalized: NormalizedProviderHeadline[] = [];

  for (const raw of input) {
    const parsed = ProviderRecordSchema.parse(raw);
    const sourceUrl = normalizeUrl(parsed.sourceUrl);
    const title = parsed.title.normalize('NFKC').replace(/[\u0000-\u001f\u007f]/g, ' ').replace(/\s+/g, ' ').trim();
    const normalizedTitle = title.toLowerCase();
    const sha256 = createHash('sha256').update(normalizedTitle, 'utf8').digest('hex');
    const key = `${sourceUrl}\n${sha256}`;
    if (seen.has(key)) continue;
    seen.add(key);

    normalized.push({
      providerId: parsed.providerId,
      providerRecordId: parsed.providerRecordId ?? null,
      publisher: parsed.publisher,
      title,
      sourceUrl,
      publishedAt: parsed.publishedAt ? new Date(parsed.publishedAt).toISOString() : null,
      providerObservedAt: parsed.providerObservedAt ? new Date(parsed.providerObservedAt).toISOString() : null,
      language: parsed.language?.trim() || null,
      normalizedTitle,
      sha256,
    });
  }

  return normalized;
}
