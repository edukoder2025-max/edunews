import assert from 'node:assert/strict';
import test from 'node:test';
import { parsePublishedInforme, reportExcerpt } from '../src/lib/public-reports';

test('parsePublishedInforme parses structured PDF format with formato, bajada, parrafos, fuentes, citas, cifras, and editor', () => {
  const report = parsePublishedInforme({
    id: 'afe8c958-e535-40b6-a12b-39bd9d6443d0',
    slug: 'informe-estructurado',
    titulo: 'Qué muestran los datos oficiales',
    formato: 'nota_breve',
    genero: 'entrevista',
    bajada: 'Una bajada propia y concisa.',
    aprobado_por: 'editor@example.com',
    aprobado_en: '2026-12-23T05:40:00.000Z',
    analisis: JSON.stringify({
      formato: 'nota_breve',
      genero: 'entrevista',
      bajada: 'Una bajada propia y concisa.',
      parrafos: ['Primer párrafo.', 'Segundo párrafo.', 'Tercer párrafo.', 'Cierre firmado.'],
      tabla_contraste: [
        { dimension: 'Género', lo_que_dice_el_medio: 'Entrevista con declaraciones directas de una persona', evidencia: 'Evalúa repregunta, no otra voz' },
        { dimension: 'Legacy', medio: 'Resumen en formato anterior', evidencia: 'Soporte retrocompatible' },
      ],
      editor: 'Redacción El Irónico',
      notas_editor: { titular_analizado: 'Titular de prueba', observaciones: ['Obs 1'], que_falta: 'Falta contexto temporal.' },
      fuentes: [
        {
          url: 'https://www.indec.gob.ar/doc.pdf',
          clase: 'fuente_primaria',
          titulo_corto: 'Informe técnico oficial',
          organismo_o_medio: 'INDEC',
          fecha_documento: '2026-12-22',
          revisada_por: 'Redacción El Irónico',
          revisada_en: '2026-12-23T05:35:00Z',
        },
        {
          url: 'http://insecure.example.test/skip',
          clase: 'contexto',
          titulo_corto: 'No HTTPS',
          organismo_o_medio: 'Inseguro',
          fecha_documento: '2026-12-22',
          revisada_por: null,
          revisada_en: null,
        },
      ],
      citas: [{ texto: 'una cita breve', url: 'https://www.indec.gob.ar/doc.pdf' }],
      cifras: [{ valor: '12', unidad: 'casos', periodo: '2026', base_comparativa: null, url: 'https://www.indec.gob.ar/doc.pdf' }],
    }),
    publicado_en: '2026-12-23T06:00:00.000Z',
    creado_en: '2026-12-23T05:00:00.000Z',
  });

  assert.equal(report.formato, 'nota_breve');
  assert.equal(report.genero, 'entrevista');
  assert.equal(report.titularAnalizado, 'Titular de prueba');
  assert.equal(report.tablaContraste.length, 2);
  assert.equal(report.tablaContraste[0]?.lo_que_dice_el_medio, 'Entrevista con declaraciones directas de una persona');
  assert.equal(report.tablaContraste[1]?.lo_que_dice_el_medio, 'Resumen en formato anterior');
  assert.equal(report.bajada, 'Una bajada propia y concisa.');
  assert.equal(report.parrafos.length, 4);
  assert.equal(report.editor, 'Redacción El Irónico');
  assert.equal(report.queFalta, 'Falta contexto temporal.');
  assert.equal(report.approvedAt, '2026-12-23T05:40:00.000Z');
  assert.equal(report.sources.length, 1);
  assert.equal(report.sources[0]?.clase, 'fuente_primaria');
  assert.equal(report.sources[0]?.tituloCorto, 'Informe técnico oficial');
  assert.equal(report.sources[0]?.fechaDocumento, '2026-12-22');
  assert.equal(report.sources[0]?.revisadaPor, 'Redacción El Irónico');
  assert.equal(report.citas.length, 1);
  assert.equal(report.cifras.length, 1);
  assert.equal(report.wordCount, 8);
});

test('parsePublishedInforme keeps compatibility with legacy report_text and data_sources', () => {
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

  assert.equal(report.formato, 'informe');
  assert.match(report.reportText, /Primer párrafo analítico/);
  assert.equal(report.parrafos.length, 2);
  assert.equal(report.comparisonText, 'Comparación breve frente al encuadre.');
  assert.equal(report.sources.length, 1);
  assert.equal(report.sources[0]?.url, 'https://www.boletinoficial.gob.ar/');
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
