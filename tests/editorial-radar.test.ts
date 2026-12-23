import assert from 'node:assert/strict';
import test from 'node:test';
import {
  buildRadarGenerationInput,
  discoverEditorialRadarTopics,
  GDELT_ATTRIBUTION_NAME,
  GDELT_ATTRIBUTION_URL,
  RADAR_RSS_SOURCES,
} from '../src/lib/editorial-radar';
import { buildGenerationPrompt, validateEditorialGenerationInput } from '../src/lib/editorial-generation';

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

test('buildRadarGenerationInput requires citing GDELT Project when candidate originates from GDELT', () => {
  const input = buildRadarGenerationInput({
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
  }, '2026-12-20T01:10:00.000Z');

  const validated = validateEditorialGenerationInput(input);
  assert.equal(validated.primaryEvidence[0]?.id, 'gdelt-project');
  assert.equal(validated.primaryEvidence[0]?.outlet, GDELT_ATTRIBUTION_NAME);
  assert.equal(validated.primaryEvidence[0]?.url, GDELT_ATTRIBUTION_URL);
  assert.equal(validated.primaryEvidence[1]?.url, 'https://medio.example.ar/datos');

  const prompt = buildGenerationPrompt(validated);
  assert.match(prompt, /ATRIBUCIÓN OBLIGATORIA A GDELT/);
  assert.match(prompt, /https:\/\/www\.gdeltproject\.org\//);
});
