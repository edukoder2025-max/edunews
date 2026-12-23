import { timingSafeEqual } from 'node:crypto';
import { parseRss, type ParsedHeadline } from './rss';

export interface SiteFeed {
  name: string;
  slug: string;
  country: string;
  url: string;
  feed_url: string | null;
  active: boolean;
  verification_note?: string;
}

export type HeadlineOutcome = 'inserted' | 'unchanged' | 'changed';

export interface IngestionRepository {
  isIngestionEnabled(): Promise<boolean>;
  upsertMedium(feed: SiteFeed): Promise<string>;
  upsertHeadline(mediumId: string, headline: ParsedHeadline): Promise<HeadlineOutcome>;
}

export interface IngestionDependencies {
  cronSecret: string | undefined;
  feeds: SiteFeed[];
  fetchFeed: (feedUrl: string) => Promise<string>;
  createRepository: () => IngestionRepository;
}

export interface IngestionCounts {
  feeds_total: number;
  feeds_skipped: number;
  feeds_ok: number;
  feeds_failed: number;
  items_parsed: number;
  inserted: number;
  unchanged: number;
  changed: number;
  errors: number;
}

function jsonResponse(status: number, body: unknown): Response {
  return Response.json(body, {
    status,
    headers: { 'Cache-Control': 'no-store, max-age=0' },
  });
}

function authorized(header: string | null, configuredSecret: string | undefined): boolean {
  if (!configuredSecret || configuredSecret.length < 32 || !header) return false;
  const match = /^Bearer (.+)$/.exec(header);
  if (!match) return false;
  const expected = Buffer.from(configuredSecret, 'utf8');
  const supplied = Buffer.from(match[1], 'utf8');
  return expected.length === supplied.length && timingSafeEqual(expected, supplied);
}

function validHttpsFeedUrl(value: string | null): value is string {
  if (!value) return false;
  try {
    return new URL(value).protocol === 'https:';
  } catch {
    return false;
  }
}

/** Authentication happens before the privileged repository is constructed or any feed is fetched. */
export async function handleIngestion(
  request: Request,
  dependencies: IngestionDependencies,
): Promise<Response> {
  if (!authorized(request.headers.get('authorization'), dependencies.cronSecret)) {
    return jsonResponse(401, { error: 'unauthorized' });
  }

  const counts: IngestionCounts = {
    feeds_total: dependencies.feeds.length,
    feeds_skipped: 0,
    feeds_ok: 0,
    feeds_failed: 0,
    items_parsed: 0,
    inserted: 0,
    unchanged: 0,
    changed: 0,
    errors: 0,
  };

  let repository: IngestionRepository;
  try {
    repository = dependencies.createRepository();
    if (!(await repository.isIngestionEnabled())) {
      counts.feeds_skipped = dependencies.feeds.length;
      return jsonResponse(200, { ok: true, ingestion_enabled: false, counts });
    }
  } catch {
    return jsonResponse(503, { error: 'ingestion_storage_unavailable', counts });
  }

  for (const feed of dependencies.feeds) {
    if (!feed.active || !validHttpsFeedUrl(feed.feed_url)) {
      counts.feeds_skipped += 1;
      continue;
    }

    try {
      const mediumId = await repository.upsertMedium(feed);
      const xml = await dependencies.fetchFeed(feed.feed_url);
      const headlines = parseRss(xml).slice(0, 50);
      counts.feeds_ok += 1;
      counts.items_parsed += headlines.length;
      for (const headline of headlines) {
        try {
          const outcome = await repository.upsertHeadline(mediumId, headline);
          counts[outcome] += 1;
        } catch {
          counts.errors += 1;
        }
      }
    } catch {
      counts.feeds_failed += 1;
      counts.errors += 1;
    }
  }

  return jsonResponse(200, { ok: counts.feeds_failed === 0 && counts.errors === 0, counts });
}
