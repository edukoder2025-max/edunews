import assert from 'node:assert/strict';
import test from 'node:test';
import feeds from '../feeds.json';
import {
  handleIngestion,
  type IngestionRepository,
  type SiteFeed,
  type HeadlineOutcome,
} from '../src/lib/ingestion';
import { parseRss } from '../src/lib/rss';

const CRON_SECRET = 'synthetic-cron-secret-with-at-least-32-characters';
const activeFeed: SiteFeed = {
  name: 'Fuente sintética',
  slug: 'fuente-sintetica',
  country: 'AR',
  url: 'https://example.test/',
  feed_url: 'https://example.test/feed.xml',
  active: true,
};
const syntheticRss = (title: string, link = 'https://example.test/story/1') => `<?xml version="1.0"?>
<rss version="2.0"><channel><title>Synthetic fixture</title><item>
  <title>${title}</title><link>${link}</link><pubDate>Sun, 06 Dec 2026 03:00:00 GMT</pubDate>
  <description>FIXTURE BODY MUST NEVER BE STORED OR RETURNED</description>
</item></channel></rss>`;

function memoryRepository(seed: Array<{ sourceUrl: string; title: string; hash: string; state: string }> = [], enabled = true) {
  const stored = new Map(seed.map((item) => [item.sourceUrl, { ...item }]));
  const changes: Array<{ before: string; after: string; state: string }> = [];
  const repository: IngestionRepository = {
    async isIngestionEnabled() { return enabled; },
    async upsertMedium() { return 'synthetic-medium-id'; },
    async upsertHeadline(_mediumId, headline): Promise<HeadlineOutcome> {
      const old = stored.get(headline.sourceUrl);
      if (!old) {
        stored.set(headline.sourceUrl, { sourceUrl: headline.sourceUrl, title: headline.title, hash: headline.sha256, state: 'draft' });
        return 'inserted';
      }
      if (old.hash === headline.sha256) return 'unchanged';
      changes.push({ before: old.title, after: headline.title, state: 'draft' });
      stored.set(headline.sourceUrl, { sourceUrl: headline.sourceUrl, title: headline.title, hash: headline.sha256, state: 'draft' });
      return 'changed';
    },
  };
  return { repository, stored, changes };
}

function request(secret?: string): Request {
  const headers = new Headers();
  if (secret !== undefined) headers.set('authorization', `Bearer ${secret}`);
  return new Request('https://site.example.test/api/jobs/ingesta', { method: 'GET', headers });
}

test('rejects missing and incorrect CRON_SECRET with 401 before creating storage or fetching RSS', async () => {
  let storageCreated = false;
  let fetched = false;
  const dependencies = {
    cronSecret: CRON_SECRET,
    feeds: [activeFeed],
    fetchFeed: async () => { fetched = true; return syntheticRss('Synthetic title'); },
    createRepository: () => { storageCreated = true; return memoryRepository().repository; },
  };

  for (const unauthorizedRequest of [request(), request('wrong-secret')]) {
    const response = await handleIngestion(unauthorizedRequest, dependencies);
    assert.equal(response.status, 401);
    assert.deepEqual(await response.json(), { error: 'unauthorized' });
  }
  assert.equal(storageCreated, false);
  assert.equal(fetched, false);

  const missingConfiguredSecret = await handleIngestion(request(CRON_SECRET), {
    ...dependencies,
    cronSecret: undefined,
  });
  assert.equal(missingConfiguredSecret.status, 401);
});

test('parses only title, source URL, date and normalized SHA-256 from synthetic RSS', () => {
  const [headline] = parseRss(syntheticRss('  Título   sintético &amp; seguro  '));
  assert.ok(headline);
  assert.equal(headline.title, 'Título sintético & seguro');
  assert.equal(headline.sourceUrl, 'https://example.test/story/1');
  assert.equal(headline.publishedAt, '2026-12-06T03:00:00.000Z');
  assert.match(headline.sha256, /^[0-9a-f]{64}$/);
  assert.deepEqual(Object.keys(headline).sort(), ['normalizedTitle', 'publishedAt', 'sha256', 'sourceUrl', 'title']);
  assert.equal(JSON.stringify(headline).includes('FIXTURE BODY'), false);
});

test('deduplicates repeated source URLs by normalized headline hash', async () => {
  const duplicateRss = `<?xml version="1.0"?><rss><channel>
    <item><title>Una nota de prueba</title><link>https://example.test/story/dupe</link></item>
    <item><title>  UNA   NOTA DE PRUEBA </title><link>https://example.test/story/dupe</link></item>
  </channel></rss>`;
  const store = memoryRepository();
  const response = await handleIngestion(request(CRON_SECRET), {
    cronSecret: CRON_SECRET,
    feeds: [activeFeed],
    fetchFeed: async () => duplicateRss,
    createRepository: () => store.repository,
  });
  const result = await response.json() as { counts: Record<string, number> };
  assert.equal(response.status, 200);
  assert.equal(result.counts.items_parsed, 2);
  assert.equal(result.counts.inserted, 1);
  assert.equal(result.counts.unchanged, 1);
  assert.equal(store.stored.size, 1);
  assert.equal(store.changes.length, 0);
});

test('hash change updates the synthetic headline and records a draft before/after change', async () => {
  const sourceUrl = 'https://example.test/story/changed';
  const store = memoryRepository([{
    sourceUrl,
    title: 'Titular anterior de prueba',
    hash: 'a'.repeat(64),
    state: 'published',
  }]);
  const response = await handleIngestion(request(CRON_SECRET), {
    cronSecret: CRON_SECRET,
    feeds: [activeFeed],
    fetchFeed: async () => syntheticRss('Titular actualizado de prueba', sourceUrl),
    createRepository: () => store.repository,
  });
  const result = await response.json() as { counts: Record<string, number> };
  assert.equal(response.status, 200);
  assert.equal(result.counts.changed, 1);
  assert.equal(store.stored.get(sourceUrl)?.title, 'Titular actualizado de prueba');
  assert.equal(store.stored.get(sourceUrl)?.state, 'draft');
  assert.deepEqual(store.changes, [{
    before: 'Titular anterior de prueba',
    after: 'Titular actualizado de prueba',
    state: 'draft',
  }]);
});

test('closed database ingestion switch prevents feed requests', async () => {
  const store = memoryRepository([], false);
  let fetched = false;
  const response = await handleIngestion(request(CRON_SECRET), {
    cronSecret: CRON_SECRET,
    feeds: [activeFeed],
    fetchFeed: async () => { fetched = true; return syntheticRss('No se debe leer'); },
    createRepository: () => store.repository,
  });
  const result = await response.json() as { ingestion_enabled: boolean; counts: Record<string, number> };
  assert.equal(response.status, 200);
  assert.equal(result.ingestion_enabled, false);
  assert.equal(result.counts.feeds_skipped, 1);
  assert.equal(fetched, false);
});

test('feed inventory has 10 Spanish-language media entries and no feed is enabled by default', () => {
  assert.equal(feeds.length, 10);
  assert.equal(feeds.every((feed) => feed.active === false), true);
  assert.equal(feeds.every((feed) => Object.hasOwn(feed, 'feed_url')), true);
});
