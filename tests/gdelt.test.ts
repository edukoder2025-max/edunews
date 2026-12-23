import assert from 'node:assert/strict';
import test from 'node:test';
import { createGdeltProvider, GdeltRateLimitError } from '../src/lib/gdelt';
import { normalizeProviderRecords } from '../src/lib/source-provider';

const gdeltResponse = {
  articles: [
    {
      url: 'https://medio.example.ar/noticia/1',
      title: 'Titular de prueba de GDELT',
      domain: 'medio.example.ar',
      seendate: '20261208T150000Z',
      language: 'Spanish',
      sourcecountry: 'Argentina',
      socialimage: 'https://example.test/image.jpg',
    },
    {
      url: 'https://medio.example.ar/noticia/2',
      title: 'Titular duplicado inválido por cuerpo',
      domain: 'medio.example.ar',
      seendate: '20261208T150000Z',
      body: 'Must be ignored; never leave API response mapping',
    },
    { url: 'javascript:alert(1)', title: 'No debe pasar', domain: 'evil.example' },
  ],
};

test('GDELT provider construction makes no network call and bounds configured limits', () => {
  let called = false;
  createGdeltProvider({ query: 'sourcecountry:argentina', fetchImpl: async () => {
    called = true;
    return Response.json(gdeltResponse);
  } });
  assert.equal(called, false);
  assert.throws(() => createGdeltProvider({ query: ' ' }));
  assert.throws(() => createGdeltProvider({ query: 'test', maxRecords: 251 }));
});

test('GDELT adapter requests ArticleList JSON and returns only validated headline metadata', async () => {
  const captured: { url?: URL; headers?: Headers } = {};
  const provider = createGdeltProvider({
    query: 'sourcecountry:argentina',
    maxRecords: 25,
    fetchImpl: async (input, init) => {
      captured.url = new URL(String(input));
      captured.headers = new Headers(init?.headers);
      return Response.json(gdeltResponse);
    },
  });

  const raw = await provider.discover();
  assert.ok(captured.url);
  assert.equal(captured.url.origin, 'https://api.gdeltproject.org');
  assert.equal(captured.url.pathname, '/api/v2/doc/doc');
  assert.equal(captured.url.searchParams.get('mode'), 'artlist');
  assert.equal(captured.url.searchParams.get('format'), 'json');
  assert.equal(captured.url.searchParams.get('sort'), 'datedesc');
  assert.equal(captured.url.searchParams.get('maxrecords'), '25');
  assert.equal(captured.url.searchParams.get('query'), 'sourcecountry:argentina');
  assert.equal(captured.headers?.get('accept'), 'application/json');

  assert.equal(raw.length, 1);
  assert.deepEqual(Object.keys(raw[0] as object).sort(), [
    'language', 'providerId', 'providerObservedAt', 'providerRecordId', 'publishedAt', 'publisher', 'sourceUrl', 'title',
  ]);
  assert.equal(JSON.stringify(raw).includes('Must be ignored'), false);
  assert.equal(JSON.stringify(raw).includes('socialimage'), false);
  const [normalized] = normalizeProviderRecords(raw);
  assert.equal(normalized.providerId, 'gdelt-doc');
  assert.equal(normalized.publisher, 'medio.example.ar');
  assert.equal(normalized.publishedAt, null);
  assert.equal(normalized.providerObservedAt, '2026-12-08T15:00:00.000Z');
  assert.match(normalized.sha256, /^[0-9a-f]{64}$/);
});

test('GDELT adapter rejects oversized and malformed responses', async () => {
  const oversized = new Response(new ReadableStream({
    start(controller) {
      controller.enqueue(new Uint8Array(1_000_001));
      controller.close();
    },
  }));
  const tooLarge = createGdeltProvider({ query: 'test', fetchImpl: async () => oversized });
  await assert.rejects(() => tooLarge.discover(), /1 MB limit/);

  const malformed = createGdeltProvider({ query: 'test', fetchImpl: async () => Response.json({ results: [] }) });
  await assert.rejects(() => malformed.discover());
});

test('GDELT adapter excludes records that carry article text, summaries, or excerpts', async () => {
  const provider = createGdeltProvider({
    query: 'sourcecountry:argentina',
    fetchImpl: async () => Response.json({
      articles: [
        { url: 'https://medio.example/allowed', title: 'Metadata only', domain: 'medio.example', socialimage: 'https://img.example/a.jpg' },
        { url: 'https://medio.example/body', title: 'Body should be excluded', domain: 'medio.example', body: 'article body' },
        { url: 'https://medio.example/description', title: 'Description should be excluded', domain: 'medio.example', description: 'copied excerpt' },
        { url: 'https://medio.example/summary', title: 'Summary should be excluded', domain: 'medio.example', summary: 'summary text' },
      ],
    }),
  });
  const records = await provider.discover();
  assert.equal(records.length, 1);
  assert.equal((records[0] as { title: string }).title, 'Metadata only');
  assert.doesNotMatch(JSON.stringify(records), /article body|copied excerpt|summary text|socialimage/);
});

test('GDELT adapter handles empty {} payload, forwards timespan, and retries HTTP 429 once', async () => {
  const seenUrls: URL[] = [];
  const emptyProvider = createGdeltProvider({
    query: 'sourcelang:spanish presupuesto',
    timespan: '7d',
    fetchImpl: async (input) => {
      seenUrls.push(new URL(String(input)));
      return Response.json({});
    },
  });
  assert.deepEqual(await emptyProvider.discover(), []);
  assert.equal(seenUrls[0]?.searchParams.get('timespan'), '7d');

  let attempts = 0;
  const delays: number[] = [];
  const retryProvider = createGdeltProvider({
    query: 'sourcelang:spanish litio',
    retryDelayMs: 5200,
    sleeper: async (ms) => { delays.push(ms); },
    fetchImpl: async () => {
      attempts += 1;
      if (attempts === 1) return new Response('rate limit', { status: 429 });
      return Response.json({ articles: [{ url: 'https://medio.example/ok', title: 'OK tras reintento', domain: 'medio.example' }] });
    },
  });
  const retried = await retryProvider.discover();
  assert.equal(retried.length, 1);
  assert.equal(attempts, 2);
  assert.deepEqual(delays, [5200]);

  let always429Calls = 0;
  const failingProvider = createGdeltProvider({
    query: 'sourcelang:spanish litio',
    sleeper: async () => undefined,
    fetchImpl: async () => {
      always429Calls += 1;
      return new Response('rate limit', { status: 429 });
    },
  });
  await assert.rejects(() => failingProvider.discover(), GdeltRateLimitError);
  assert.equal(always429Calls, 2);
});
