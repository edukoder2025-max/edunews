import assert from 'node:assert/strict';
import test from 'node:test';
import { parsePublishedInforme, reportExcerpt } from '../src/lib/public-reports';

test('parsePublishedInforme extracts prose, comparison, and HTTPS-only sources cleanly', () => {
  const report = parsePublishedInforme({
    id: '3082d1a4-ad78-4c4a-8412-9deb80a4e336',
    slug: 'revision-demo',
    titulo: 'Análisis de prueba',
    analisis: JSON.stringify({
      report_text: 'Primer párrafo analítico.\n\nSegundo párrafo con contexto.',
      comparison_text: 'Comparación breve frente al encuadre.',
      data_sources: [
        { id: 'primary-1', outlet: 'Boletín Oficial', source_url: 'https://www.boletinoficial.gob.ar/' },
        { id: 'unsafe', outlet: 'Inseguro', source_url: 'http://insecure.example.test/' },
      ],
    }),
    publicado_en: '2026-12-20T02:30:00.000Z',
    creado_en: '2026-12-20T02:20:00.000Z',
  });

  assert.equal(report.slug, 'revision-demo');
  assert.equal(report.title, 'Análisis de prueba');
  assert.match(report.reportText, /Primer párrafo analítico/);
  assert.equal(report.comparisonText, 'Comparación breve frente al encuadre.');
  assert.deepEqual(report.sources, [{ id: 'primary-1', outlet: 'Boletín Oficial', url: 'https://www.boletinoficial.gob.ar/' }]);
  assert.equal(report.publishedAt, '2026-12-20T02:30:00.000Z');
  assert.equal(report.wordCount, 7);
  assert.equal(report.discoveryAttribution, null);
});

test('parsePublishedInforme extracts GDELT discovery attribution when present', () => {
  const report = parsePublishedInforme({
    id: '22222222-2222-4222-8222-222222222222',
    slug: 'propuesta-gdelt',
    titulo: 'Informe descubierto en GDELT',
    analisis: JSON.stringify({
      report_text: 'Análisis verificado.',
      comparison_text: 'Comparación breve.',
      data_sources: [
        { id: 'gdelt-project', outlet: 'GDELT Project (GDELT DOC 2.0)', source_url: 'https://www.gdeltproject.org/' },
      ],
      discovery_attribution: { name: 'GDELT Project (GDELT DOC 2.0)', url: 'https://www.gdeltproject.org/' },
    }),
    publicado_en: '2026-12-20T03:00:00.000Z',
    creado_en: '2026-12-20T03:00:00.000Z',
  });
  assert.deepEqual(report.discoveryAttribution, {
    name: 'GDELT Project (GDELT DOC 2.0)',
    url: 'https://www.gdeltproject.org/',
  });
});

test('parsePublishedInforme falls back gracefully on plain text and reportExcerpt bounds length', () => {
  const plain = parsePublishedInforme({
    id: '11111111-1111-4111-8111-111111111111',
    slug: 'texto-plano',
    titulo: 'Informe plano',
    analisis: 'Contenido en texto plano sin JSON.',
    publicado_en: null,
    creado_en: '2026-12-20T02:00:00.000Z',
  });
  assert.equal(plain.reportText, 'Contenido en texto plano sin JSON.');
  assert.equal(plain.comparisonText, '');
  assert.deepEqual(plain.sources, []);
  assert.equal(plain.publishedAt, '2026-12-20T02:00:00.000Z');

  const excerpt = reportExcerpt('palabra '.repeat(60), 40);
  assert.ok(excerpt.length <= 41);
  assert.ok(excerpt.endsWith('…'));
});
