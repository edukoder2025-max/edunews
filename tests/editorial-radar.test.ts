import assert from 'node:assert/strict';
import test from 'node:test';
import {
  buildCoverageSourceFromCandidate,
  buildGdeltSearchQuery,
  discoverEditorialRadarTopics,
  GDELT_ATTRIBUTION_NAME,
  GDELT_ATTRIBUTION_URL,
  GDELT_DEFAULT_QUERIES,
  RADAR_RSS_SOURCES,
} from '../src/lib/editorial-radar';

test('RADAR_RSS_SOURCES contains expanded Spanish-language HTTPS feeds only', () => {
  assert.ok(RADAR_RSS_SOURCES.length >= 9);
  for (const source of RADAR_RSS_SOURCES) {
    assert.ok(source.feedUrl.startsWith('https://'), `${source.slug} must use HTTPS`);
  }
});

test('discoverEditorialRadarTopics combines GDELT and RSS metadata, filters non-HTTPS, and attributes GDELT', async () => {
  const gdeltPayload = {
    articles: [
      {
        url: 'https://medio.example.ar/transparencia-1',
        title: 'Informe sobre licitación pública en compras estatales',
        domain: 'medio.example.ar',
        seendate: '20261220T010000Z',
        language: 'Spanish',
      },
      {
        url: 'http://insecure.example.ar/omitido',
        title: 'Debe descartarse por ser HTTP',
        domain: 'insecure.example.ar',
      },
    ],
  };

  const rssXml = `<?xml version="1.0"?><rss version="2.0"><channel><title>Feed</title>
    <item><title>Auditoría oficial sobre ejecución del presupuesto nacional</title><link>https://factcheck.example.org/auditoria</link><pubDate>Sun, 20 Dec 2026 01:05:00 GMT</pubDate><description>Cuerpo ignorado</description></item>
  </channel></rss>`;

  const result = await discoverEditorialRadarTopics({
    gdeltQueries: ['sourcelang:spa transparencia'],
    rssSources: [{ name: 'Chequeado Prueba', slug: 'chequeado-prueba', country: 'AR', feedUrl: 'https://factcheck.example.org/rss', kind: 'factcheck' }],
    fetcher: async (input) => {
      const url = String(input);
      if (url.startsWith('https://api.gdeltproject.org/')) return Response.json(gdeltPayload);
      return new Response(rssXml, { status: 200, headers: { 'content-type': 'application/xml' } });
    },
  });

  assert.equal(result.stats.gdeltCount, 1);
  assert.equal(result.stats.rssCount, 1);
  assert.equal(result.candidates[0]?.origin, 'gdelt');
  assert.equal(result.candidates[0]?.attributionName, GDELT_ATTRIBUTION_NAME);
  assert.equal(result.candidates[0]?.attributionUrl, GDELT_ATTRIBUTION_URL);
  assert.equal(result.candidates[1]?.origin, 'rss');
  assert.equal(JSON.stringify(result).includes('Cuerpo ignorado'), false);
});

test('buildCoverageSourceFromCandidate classifies media links strictly as cobertura_analizada (never fuente_primaria)', () => {
  const sources = buildCoverageSourceFromCandidate({
    id: 'gdelt-1',
    origin: 'gdelt',
    publisher: 'medio.example.ar',
    title: 'Debate sobre datos abiertos municipales',
    sourceUrl: 'https://medio.example.ar/datos',
    observedAt: '2026-12-20T01:00:00.000Z',
    language: 'Spanish',
    sha256: 'a'.repeat(64),
    attributionName: GDELT_ATTRIBUTION_NAME,
    attributionUrl: GDELT_ATTRIBUTION_URL,
  });

  assert.equal(sources.length, 2);
  assert.equal(sources[0]?.clase, 'cobertura_analizada');
  assert.equal(sources[0]?.revisada_por, null);
  assert.equal(sources[0]?.url, 'https://medio.example.ar/datos');
  assert.equal(sources[1]?.clase, 'contexto');
  assert.equal(sources[1]?.url, GDELT_ATTRIBUTION_URL);
  assert.equal(sources.some((s) => s.clase === 'fuente_primaria'), false);
});

test('discoverEditorialRadarTopics strips utm_ params and XML entities from discovered RSS URLs', async () => {
  const rssXml = `<?xml version="1.0"?><rss version="2.0"><channel><title>Feed</title>
    <item><title>Entrevista con datos limpios</title><link>https://factcheck.example.org/nota?utm_source=rss&#038;utm_medium=rss&#038;keep=1</link></item>
  </channel></rss>`;
  const result = await discoverEditorialRadarTopics({
    gdeltProviders: [],
    rssSources: [{ name: 'CIPER Prueba', slug: 'ciper', country: 'CL', feedUrl: 'https://factcheck.example.org/rss', kind: 'factcheck' }],
    fetcher: async () => new Response(rssXml, { status: 200, headers: { 'content-type': 'application/xml' } }),
  });
  assert.equal(result.candidates[0]?.sourceUrl, 'https://factcheck.example.org/nota?keep=1');
});

test('buildGdeltSearchQuery uses single default query and omits parentheses around single terms', () => {
  assert.equal(GDELT_DEFAULT_QUERIES.length, 1);
  assert.equal(buildGdeltSearchQuery(''), GDELT_DEFAULT_QUERIES[0]);
  assert.equal(buildGdeltSearchQuery('presupuesto'), 'sourcelang:spanish presupuesto');
  assert.equal(buildGdeltSearchQuery('litio argentina'), 'sourcelang:spanish litio argentina');
  assert.equal(buildGdeltSearchQuery('litio OR cobre'), 'sourcelang:spanish (litio OR cobre)');
  assert.equal(buildGdeltSearchQuery('(inflacion)'), 'sourcelang:spanish inflacion');
});

test('discoverEditorialRadarTopics reports GDELT 429 error while keeping filtered RSS results', async () => {
  const rssXml = `<?xml version="1.0"?><rss version="2.0"><channel><title>Feed</title>
    <item><title>Debate sobre presupuesto nacional 2027</title><link>https://factcheck.example.org/p1</link><pubDate>Sun, 20 Dec 2026 01:05:00 GMT</pubDate></item>
    <item><title>Resultados de partido de tenis</title><link>https://factcheck.example.org/p2</link><pubDate>Sun, 20 Dec 2026 01:06:00 GMT</pubDate></item>
  </channel></rss>`;

  const result = await discoverEditorialRadarTopics({
    gdeltQueries: ['sourcelang:spanish presupuesto'],
    searchQuery: 'presupuesto',
    sleeper: async () => undefined,
    rssSources: [{ name: 'Chequeado Prueba', slug: 'chequeado-prueba', country: 'AR', feedUrl: 'https://factcheck.example.org/rss', kind: 'factcheck' }],
    fetcher: async (input) => {
      const url = String(input);
      if (url.startsWith('https://api.gdeltproject.org/')) return new Response('rate limit', { status: 429 });
      return new Response(rssXml, { status: 200, headers: { 'content-type': 'application/xml' } });
    },
  });

  assert.equal(result.stats.gdeltCount, 0);
  assert.equal(result.stats.rssCount, 1);
  assert.match(String(result.stats.gdeltError), /429/);
  assert.equal(result.candidates[0]?.title, 'Debate sobre presupuesto nacional 2027');
});

test('discoverEditorialRadarTopics fetches RSS feeds concurrently and tolerates failing feeds', async () => {
  let inFlight = 0;
  let maxInFlight = 0;
  const result = await discoverEditorialRadarTopics({
    gdeltProviders: [],
    rssSources: [
      { name: 'Medio A', slug: 'a', country: 'AR', feedUrl: 'https://a.example.org/rss', kind: 'media' },
      { name: 'Medio B', slug: 'b', country: 'AR', feedUrl: 'https://b.example.org/rss', kind: 'media' },
      { name: 'Medio C', slug: 'c', country: 'AR', feedUrl: 'https://c.example.org/rss', kind: 'media' },
    ],
    fetcher: async (input) => {
      inFlight += 1;
      maxInFlight = Math.max(maxInFlight, inFlight);
      await new Promise((resolve) => setTimeout(resolve, 25));
      inFlight -= 1;
      const url = String(input);
      if (url.includes('b.example.org')) return new Response('fail', { status: 503 });
      const title = url.includes('a.example.org') ? 'Nota de Medio A' : 'Nota de Medio C';
      const xml = `<?xml version="1.0"?><rss version="2.0"><channel><title>Feed</title><item><title>${title}</title><link>${url}/item</link></item></channel></rss>`;
      return new Response(xml, { status: 200, headers: { 'content-type': 'application/xml' } });
    },
  });

  assert.ok(maxInFlight >= 2, `Expected concurrent RSS fetches, got maxInFlight=${maxInFlight}`);
  assert.equal(result.stats.rssCount, 2);
  assert.equal(result.stats.errors, 1);
});
