import assert from 'node:assert/strict';
import test from 'node:test';
import {
  buildCoverageSourceFromCandidate,
  discoverEditorialRadarTopics,
  GDELT_ATTRIBUTION_NAME,
  GDELT_ATTRIBUTION_URL,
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
