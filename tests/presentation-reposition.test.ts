import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { readFile } from 'node:fs/promises';
import { join } from 'node:path';
import test from 'node:test';
import { getLatestCorrectionDate } from '../src/lib/public-corrections';
import {
  hasAccessibleKeyDocuments,
  hasVerifiedHumanReview,
  hasVerifiedPrimarySources,
  parsePublishedInforme,
  publicGeneroLabel,
} from '../src/lib/public-reports';
import {
  DEFAULT_EDITORIAL_OWNER_NAME,
  DEFAULT_PUBLIC_CONTACT_EMAIL,
  resolvePublicAboutWhyText,
  SITE_META_DESCRIPTION,
} from '../src/lib/seo-config';

const root = process.cwd();

const PUBLIC_FILES = [
  'src/app/layout.tsx',
  'src/app/page.tsx',
  'src/app/opengraph-image.tsx',
  'src/app/informes/page.tsx',
  'src/app/informes/[fecha]/page.tsx',
  'src/app/informes/[fecha]/opengraph-image.tsx',
  'src/app/sobre/page.tsx',
  'src/app/metodologia/page.tsx',
  'src/app/correcciones/page.tsx',
  'src/app/contacto/page.tsx',
  'src/app/newsletter/page.tsx',
  'src/app/apoyar/page.tsx',
  'src/app/privacidad/page.tsx',
  'src/app/terminos/page.tsx',
  'src/components/SiteChrome.tsx',
  'src/components/StructuredData.tsx',
  'src/components/ContrastBadge.tsx',
  'src/components/CorrectionNotice.tsx',
  'src/components/GoogleContribution.tsx',
  'src/components/NewsletterSubscribeForm.tsx',
  'src/lib/demo-content.ts',
];

const RETIRED_PHRASES = [
  'informe verificado',
  'periodismo de contraste',
  'fuente primaria verificada',
  'revisión editorial humana',
  'control humano',
  'crítica periodística',
  'noticia dura',
  'primera plana',
  'sin copia de terceros',
  'contrapeso documental',
  'pendiente de revisión legal',
  '[completar por el editor]',
  'sarmientoisrael118@gmail.com',
];

const DISALLOWED_PLURAL_CALLS = [
  'avisanos',
  'escribinos',
  'cómo lo hacemos',
];

function stripComments(source: string): string {
  return source
    .replace(/\/\*[\s\S]*?\*\//g, '')
    .replace(/^\s*\/\/.*$/gm, '');
}

test('Reposicionamiento público: sin cadenas retiradas, avisos internos ni correo personal', async () => {
  for (const relPath of PUBLIC_FILES) {
    const raw = await readFile(join(root, relPath), 'utf8');
    const content = stripComments(raw).toLowerCase();
    for (const phrase of RETIRED_PHRASES) {
      assert.equal(
        content.includes(phrase),
        false,
        `El archivo público ${relPath} todavía contiene la cadena retirada: "${phrase}"`,
      );
    }
    for (const plural of DISALLOWED_PLURAL_CALLS) {
      assert.equal(
        content.includes(plural),
        false,
        `El archivo público ${relPath} debe usar singular y contiene: "${plural}"`,
      );
    }
  }
});

test('Configuración centralizada: nombre, email público, descripción <= 155 y bio opcional oculta', () => {
  assert.equal(DEFAULT_EDITORIAL_OWNER_NAME, 'Israel Sarmiento');
  assert.equal(DEFAULT_PUBLIC_CONTACT_EMAIL, 'edukoder2025@gmail.com');
  assert.ok(SITE_META_DESCRIPTION.length <= 155);
  assert.equal(resolvePublicAboutWhyText({}), null);
  assert.equal(resolvePublicAboutWhyText({ PUBLIC_ABOUT_WHY_TEXT: '   ' }), null);
  assert.equal(resolvePublicAboutWhyText({ PUBLIC_ABOUT_WHY_TEXT: 'Motivo propio.' }), 'Motivo propio.');
  assert.equal(publicGeneroLabel('noticia_dura'), 'Noticia');
});

test('Lógica de insignia de contraste intacta en los cuatro escenarios condicionales', () => {
  const baseRow = (extra: Record<string, unknown>) => parsePublishedInforme({
    id: '33333333-3333-4333-8333-333333333333',
    slug: 'caso-badge',
    titulo: 'Caso de prueba',
    formato: 'informe',
    analisis: JSON.stringify({
      parrafos: ['Párrafo único de prueba.'],
      ...extra,
    }),
    publicado_en: '2026-12-24T12:00:00Z',
    creado_en: '2026-12-24T11:00:00Z',
  });

  const ok = baseRow({
    fuentes: [{
      url: 'https://www.boletinoficial.gob.ar/detalleAviso/primera/1/20261224',
      clase: 'fuente_primaria',
      organismo_o_medio: 'Boletín Oficial',
      fecha_documento: '2026-12-24',
      revisada_por: 'Israel Sarmiento',
      revisada_en: '2026-12-24T12:00:00Z',
    }],
  });
  assert.equal(hasAccessibleKeyDocuments(ok), true);
  assert.equal(hasVerifiedPrimarySources(ok), true);
  assert.equal(hasVerifiedHumanReview(ok), true);

  const sinPrimaria = baseRow({
    fuentes: [{
      url: 'https://www.perfil.com/nota',
      clase: 'cobertura_analizada',
      organismo_o_medio: 'Perfil',
      fecha_documento: '2026-12-24',
      revisada_por: 'Israel Sarmiento',
      revisada_en: '2026-12-24T12:00:00Z',
    }],
  });
  assert.equal(hasVerifiedPrimarySources(sinPrimaria), false);
  assert.equal(hasVerifiedHumanReview(sinPrimaria), false);

  const sinFirmaHumana = baseRow({
    fuentes: [{
      url: 'https://www.boletinoficial.gob.ar/detalleAviso/primera/2/20261224',
      clase: 'fuente_primaria',
      organismo_o_medio: 'Boletín Oficial',
      fecha_documento: '2026-12-24',
      revisada_por: 'Redacción El Irónico',
      revisada_en: '2026-12-24T12:00:00Z',
    }],
  });
  assert.equal(hasVerifiedPrimarySources(sinFirmaHumana), false);
  assert.equal(hasVerifiedHumanReview(sinFirmaHumana), false);

  const docInaccesible = baseRow({
    documento_clave_inaccesible: true,
    fuentes: [{
      url: 'https://www.boletinoficial.gob.ar/detalleAviso/primera/3/20261224',
      clase: 'fuente_primaria',
      organismo_o_medio: 'Boletín Oficial',
      fecha_documento: '2026-12-24',
      revisada_por: 'Israel Sarmiento',
      revisada_en: '2026-12-24T12:00:00Z',
    }],
  });
  assert.equal(hasAccessibleKeyDocuments(docInaccesible), false);
  assert.equal(hasVerifiedPrimarySources(docInaccesible), false);
});

test('Integridad de informes: parsePublishedInforme preserva slug, título, bajada, párrafos, citas y cifras por SHA-256', () => {
  const originalPayload = {
    slug: 'informe-integridad-1',
    titulo: 'Titular original sin cambios',
    bajada: 'Bajada original exacta.',
    parrafos: [
      'Primer párrafo con dato 15 % y referencia.',
      'Segundo párrafo de cierre.',
    ],
    citas: [{ texto: 'Cita breve original de prueba', url: 'https://www.boletinoficial.gob.ar/doc' }],
    cifras: [{ valor: '15', unidad: '%', periodo: '2026', base_comparativa: null, url: 'https://www.boletinoficial.gob.ar/doc' }],
  };
  const parsed = parsePublishedInforme({
    id: '44444444-4444-4444-8444-444444444444',
    slug: originalPayload.slug,
    titulo: originalPayload.titulo,
    bajada: originalPayload.bajada,
    analisis: JSON.stringify({
      parrafos: originalPayload.parrafos,
      citas: originalPayload.citas,
      cifras: originalPayload.cifras,
    }),
    publicado_en: '2026-12-24T12:00:00Z',
    creado_en: '2026-12-24T11:00:00Z',
  });

  const beforeHash = createHash('sha256').update(JSON.stringify(originalPayload)).digest('hex');
  const afterHash = createHash('sha256').update(JSON.stringify({
    slug: parsed.slug,
    titulo: parsed.title,
    bajada: parsed.bajada,
    parrafos: parsed.parrafos,
    citas: parsed.citas,
    cifras: parsed.cifras,
  })).digest('hex');
  assert.equal(afterHash, beforeHash);
});

test('Correcciones: getLatestCorrectionDate ordena descendente y devuelve null en lista vacía', () => {
  assert.equal(getLatestCorrectionDate([]), null);
  const latest = getLatestCorrectionDate([
    { id: '1', informeId: 'a', informeSlug: 'uno', informeTitulo: 'Uno', nota: 'Vieja', fecha: '2026-12-10T10:00:00Z' },
    { id: '2', informeId: 'a', informeSlug: 'uno', informeTitulo: 'Uno', nota: 'Nueva', fecha: '2026-12-26T15:30:00Z' },
    { id: '3', informeId: 'a', informeSlug: 'uno', informeTitulo: 'Uno', nota: 'Media', fecha: '2026-12-20T08:00:00Z' },
  ]);
  assert.equal(latest, '2026-12-26T15:30:00Z');
});
