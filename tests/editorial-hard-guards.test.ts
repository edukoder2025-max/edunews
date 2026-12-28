import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { join } from 'node:path';
import test from 'node:test';
import {
  computeOutletDistribution,
  evaluatePublicationConcentration,
  type PublishedOutletWindowRecord,
} from '../src/lib/editorial-concentration';
import { evaluatePublishedInformesDryRun } from '../src/lib/editorial-dry-run-audit';
import { evaluateInformeForPublication } from '../src/lib/editorial-publish-guard';
import {
  esNombreRevisorHumano,
  NotasEditorGeneracionSchema,
  NotasEditorSchema,
} from '../src/lib/editorial-schemas';
import { REGLAS, validarBorrador } from '../src/lib/editorial-validator';
import {
  buildMetaDescription,
  hasVerifiedHumanReview,
  hasVerifiedPrimarySources,
  parsePublishedInforme,
  partitionReportSources,
} from '../src/lib/public-reports';

const root = process.cwd();
const letras = ['alfa', 'beta', 'gama', 'delta', 'eta', 'zeta', 'tau'];
const makeWords = (n: number) => Array.from({ length: n }, (_, i) => letras[i % 7]).join(' ');
const validNotaBreveParrafos = REGLAS.nota_breve.porParrafo.map((r) => makeWords(Math.round((r.min + r.max) / 2)));

function validBaseNotes(overrides: Record<string, unknown> = {}) {
  return {
    formato: 'nota_breve' as const,
    genero: 'noticia_dura' as const,
    genero_pieza: 'noticia_dura' as const,
    lectura_completa: true,
    titular_analizado: 'El Concejo aprueba resolución sin cronograma de metas',
    actores_clave: ['Concejo Municipal', 'Diario Demo'],
    personas_verificadas: [],
    observaciones: [
      'El titular presenta el anuncio como ejecución inmediata sin plazo publicado.',
      'La resolución oficial de 2026-12-10 fija 12 etapas sin presupuesto asignado.',
      'La cobertura omite el anexo técnico donde constan las salvedades.',
    ],
    que_falta: 'La cobertura no cita el cronograma oficial ni las salvedades del anexo técnico.',
    criticas: [
      {
        que_afirma_nota: 'Presenta la resolución como implementación inmediata sin salvedades',
        cita_texto: 'el cronograma aún no rige',
        cita_url: 'https://diario.example.org/nota-1',
        dato_correcto: 'El expediente 2026-12-10 fija 12 etapas sujetas a reglamentación posterior',
        fuente_donde_se_comprueba: 'Boletín Oficial Municipal (https://gob.example.org/res-12)',
        es_error_factual_verificable: true,
      },
    ],
    citas: [{ texto: 'el cronograma aún no rige', url: 'https://gob.example.org/res-12' }],
    cifras: [{ valor: '12', unidad: 'etapas', periodo: '2026', base_comparativa: null, url: 'https://gob.example.org/res-12' }],
    fuentes: [
      {
        url: 'https://gob.example.org/res-12',
        clase: 'fuente_primaria' as const,
        titulo_corto: 'Resolución oficial 12 etapas',
        organismo_o_medio: 'Boletín Oficial Municipal',
        fecha_documento: '2026-12-10',
        revisada_por: 'Lucas Sarmiento',
        revisada_en: '2026-12-22T12:00:00Z',
      },
      {
        url: 'https://diario.example.org/nota-1',
        clase: 'cobertura_analizada' as const,
        titulo_corto: 'Nota publicada en Diario Demo',
        organismo_o_medio: 'Diario Demo',
        fecha_documento: '2026-12-11',
        revisada_por: 'Lucas Sarmiento',
        revisada_en: '2026-12-22T12:05:00Z',
      },
    ],
    editor: 'Lucas Sarmiento',
    ...overrides,
  };
}

test('Punto 2 y 6: nota breve sin fuente primaria revisada falla sin excepciones por formato', () => {
  const sinPrimaria = validBaseNotes({
    fuentes: [validBaseNotes().fuentes[1]],
  });
  assert.equal(NotasEditorSchema.safeParse(sinPrimaria).success, false);
  assert.equal(NotasEditorGeneracionSchema.safeParse(sinPrimaria).success, false);

  const conPrimariaSinRevisar = validBaseNotes({
    fuentes: [
      { ...validBaseNotes().fuentes[0], revisada_por: null, revisada_en: null },
      validBaseNotes().fuentes[1],
    ],
  });
  assert.equal(NotasEditorSchema.safeParse(conPrimariaSinRevisar).success, false);

  const conPrimariaRevisada = validBaseNotes();
  assert.equal(NotasEditorSchema.safeParse(conPrimariaRevisada).success, true);
});

test('Punto 6 (3b): crítica sin los tres campos obligatorios (qué afirma + cita/enlace, dato correcto, fuente) falla', () => {
  assert.equal(NotasEditorSchema.safeParse(validBaseNotes({ criticas: [] })).success, false);

  const criticaBase = validBaseNotes().criticas[0]!;
  for (const field of ['que_afirma_nota', 'cita_texto', 'cita_url', 'dato_correcto', 'fuente_donde_se_comprueba'] as const) {
    const mutated = { ...criticaBase, [field]: '' };
    assert.equal(
      NotasEditorSchema.safeParse(validBaseNotes({ criticas: [mutated] })).success,
      false,
      `missing ${field} should fail`,
    );
  }

  // Cita de 16 palabras en critica también falla.
  assert.equal(
    NotasEditorSchema.safeParse(
      validBaseNotes({
        criticas: [{ ...criticaBase, cita_texto: Array.from({ length: 16 }, () => 'palabra').join(' ') }],
      }),
    ).success,
    false,
  );
});

test('Punto 6 (3c): pieza de entretenimiento_celebridades sin error factual verificable falla; con error verificable pasa', () => {
  const criticaSinErrorFactual = {
    ...validBaseNotes().criticas[0]!,
    es_error_factual_verificable: false,
  };
  const celebSinError = validBaseNotes({
    genero_pieza: 'entretenimiento_celebridades',
    criticas: [criticaSinErrorFactual],
  });
  const resFail = NotasEditorSchema.safeParse(celebSinError);
  assert.equal(resFail.success, false);
  if (!resFail.success) {
    assert.ok(resFail.error.issues.some((i) => /entretenimiento o celebridades/i.test(i.message)));
  }

  const celebConError = validBaseNotes({
    genero_pieza: 'entretenimiento_celebridades',
    criticas: [{ ...criticaSinErrorFactual, es_error_factual_verificable: true }],
  });
  assert.equal(NotasEditorSchema.safeParse(celebConError).success, true);
});

test('Punto 6 (3d): frases de relleno evaluativo sin evidencia asociada fallan y con evidencia pasan', () => {
  const notasValidar = {
    citas: [{ texto: 'el cronograma aún no rige', url: 'https://gob.example.org/res-12' }],
    evidenciasRespaldadas: ['Boletín Oficial Municipal'],
    textoNotas: 'Resolución 2026 con 12 etapas',
  };

  for (const filler of [
    'con precisión',
    'rigor informativo adecuado',
    'tono respetuoso y ordenado',
    'análisis riguroso',
    'cumple correctamente',
  ]) {
    const res = validarBorrador(
      {
        formato: 'nota_breve',
        titulo: 'Auditoría sobre resolución municipal',
        bajada: 'Lectura sobre omisiones documentales.',
        parrafos: [`${validNotaBreveParrafos[0]} presenta el tema ${filler}.`, ...validNotaBreveParrafos.slice(1)],
      },
      notasValidar,
    );
    assert.equal(res.ok, false, `"${filler}" without evidence must fail`);
    assert.ok(res.errores.some((e) => e.includes('relleno evaluativo')));
  }

  // Con evidencia explícita en la misma oración (cita cargada + fuente respaldada) pasa.
  const backedRes = validarBorrador(
    {
      formato: 'nota_breve',
      titulo: 'Auditoría sobre resolución municipal',
      bajada: 'Lectura sobre omisiones documentales.',
      parrafos: [
        `${validNotaBreveParrafos[0]} según el Boletín Oficial Municipal que consigna "el cronograma aún no rige" con precisión en 12 etapas.`,
        ...validNotaBreveParrafos.slice(1),
      ],
    },
    notasValidar,
  );
  assert.equal(backedRes.errores.some((e) => e.includes('relleno evaluativo')), false);
});

test('Punto 6 (3e): persona no central nombrada sin registro en personas_verificadas falla', () => {
  const notasSinPersona = {
    citas: [],
    personasVerificadas: [],
    mediosAnalizados: ['Diario Demo'],
    evidenciasRespaldadas: ['Boletín Oficial Municipal'],
    textoNotas: '',
  };
  const failRes = validarBorrador(
    {
      formato: 'nota_breve',
      titulo: 'Auditoría sobre cobertura de accidente',
      bajada: 'Lectura de atribuciones sin documento.',
      parrafos: [`${validNotaBreveParrafos[0]} citó a la testigo Lucía Fernández sin respaldo.`, ...validNotaBreveParrafos.slice(1)],
    },
    notasSinPersona,
  );
  assert.equal(failRes.ok, false);
  assert.ok(failRes.errores.some((e) => e.includes('Lucía Fernández')));

  const okRes = validarBorrador(
    {
      formato: 'nota_breve',
      titulo: 'Auditoría sobre cobertura de accidente',
      bajada: 'Lectura de atribuciones sin documento.',
      parrafos: [`${validNotaBreveParrafos[0]} citó a la testigo Lucía Fernández sin respaldo.`, ...validNotaBreveParrafos.slice(1)],
    },
    {
      ...notasSinPersona,
      personasVerificadas: [
        {
          nombre: 'Lucía Fernández',
          rol: 'Testigo mencionada en el expediente judicial',
          fuente: 'Acta judicial oficial (https://gob.example.org/acta)',
          es_figura_publica_central: false,
        },
      ],
    },
  );
  assert.equal(okRes.errores.some((e) => e.includes('Persona nombrada sin verificación')), false);
});

test('Punto 6 (3f): "Redacción" / "Redacción El Irónico" como revisor o editor falla en esquema y vista pública', () => {
  assert.equal(esNombreRevisorHumano('Redacción'), false);
  assert.equal(esNombreRevisorHumano('Redacción El Irónico'), false);
  assert.equal(esNombreRevisorHumano('Equipo Editorial'), false);
  assert.equal(esNombreRevisorHumano('admin@elironico.com'), false);
  assert.equal(esNombreRevisorHumano('Lucas'), false);
  assert.equal(esNombreRevisorHumano('Lucas Sarmiento'), true);
  assert.equal(esNombreRevisorHumano('Ana María López'), true);

  const badReviewer = validBaseNotes({
    fuentes: [
      { ...validBaseNotes().fuentes[0], revisada_por: 'Redacción El Irónico' },
      validBaseNotes().fuentes[1],
    ],
  });
  assert.equal(NotasEditorSchema.safeParse(badReviewer).success, false);

  const badEditor = validBaseNotes({ editor: 'Redacción El Irónico' });
  assert.equal(NotasEditorSchema.safeParse(badEditor).success, false);

  const parsedLegacyReport = parsePublishedInforme({
    id: '11111111-1111-4111-8111-111111111111',
    slug: 'legacy-sin-humano',
    titulo: 'Informe con firma genérica',
    analisis: JSON.stringify({
      parrafos: ['Texto de ejemplo.'],
      editor: 'Redacción El Irónico',
      fuentes: [
        {
          url: 'https://gob.example.org/doc',
          clase: 'fuente_primaria',
          titulo_corto: 'Documento oficial',
          organismo_o_medio: 'Organismo',
          fecha_documento: '2026-12-20',
          revisada_por: 'Redacción El Irónico',
          revisada_en: '2026-12-20T12:00:00Z',
        },
      ],
    }),
    publicado_en: '2026-12-20T13:00:00Z',
    creado_en: '2026-12-20T12:00:00Z',
  });
  assert.equal(hasVerifiedHumanReview(parsedLegacyReport), false);
});

test('Punto 6 (3g): superar el 40% de concentración en 30 días avisa y bloquea nuevas publicaciones del medio', () => {
  const now = new Date('2026-12-24T00:00:00Z');
  const recentRecords: PublishedOutletWindowRecord[] = [
    { id: '1', publishedAt: '2026-12-20T10:00:00Z', outlets: ['Perfil'] },
    { id: '2', publishedAt: '2026-12-19T10:00:00Z', outlets: ['Perfil'] },
    { id: '3', publishedAt: '2026-12-18T10:00:00Z', outlets: ['Clarín'] },
    { id: '4', publishedAt: '2026-12-17T10:00:00Z', outlets: ['La Nación'] },
    // Registro viejo (>30 días) no debe contar en la ventana:
    { id: '5', publishedAt: '2026-11-10T10:00:00Z', outlets: ['Perfil'] },
  ];

  const dist = computeOutletDistribution(recentRecords, { now });
  assert.equal(dist.totalPublished, 4);
  const perfilEntry = dist.outlets.find((o) => o.medio === 'Perfil');
  assert.equal(perfilEntry?.count, 2);
  assert.equal(perfilEntry?.percentage, 50);
  assert.equal(perfilEntry?.exceedsCap, true);
  assert.ok(dist.warnings.some((w) => w.includes('Perfil') && w.includes('50%')));

  // Intentar publicar otra nota sobre Perfil (3/5 = 60% > 40%) debe bloquearse.
  const blocked = evaluatePublicationConcentration(recentRecords, ['Perfil'], { now });
  assert.equal(blocked.allowed, false);
  assert.equal(blocked.blockedOutlets[0]?.medio, 'Perfil');

  // Publicar un medio nuevo para equilibrar (1/5 = 20% <= 40%) sí se permite.
  const allowed = evaluatePublicationConcentration(recentRecords, ['CIPER Chile'], { now });
  assert.equal(allowed.allowed, true);
});

test('Punto 6 (4): portada no rotula medios (cobertura_analizada) como fuente primaria, lógica condicional intacta y descripciones <= 155 chars', async () => {
  const sampleReport = parsePublishedInforme({
    id: '22222222-2222-4222-8222-222222222222',
    slug: 'ejemplo-portada',
    titulo: 'Contraste climático y cobertura',
    formato: 'informe',
    analisis: JSON.stringify({
      parrafos: ['Texto de ejemplo.'],
      editor: 'Lucas Sarmiento',
      fuentes: [
        {
          url: 'https://www.noaa.gov/doc-1',
          clase: 'fuente_primaria',
          titulo_corto: 'Reporte NOAA 1',
          organismo_o_medio: 'NOAA',
          fecha_documento: '2026-12-20',
          revisada_por: 'Lucas Sarmiento',
          revisada_en: '2026-12-21T10:00:00Z',
        },
        {
          url: 'https://www.noaa.gov/doc-2',
          clase: 'fuente_primaria',
          titulo_corto: 'Reporte NOAA 2',
          organismo_o_medio: 'NOAA',
          fecha_documento: '2026-12-20',
          revisada_por: 'Lucas Sarmiento',
          revisada_en: '2026-12-21T10:00:00Z',
        },
        {
          url: 'https://www.perfil.com/nota-ejemplo',
          clase: 'cobertura_analizada',
          titulo_corto: 'Cobertura de Perfil',
          organismo_o_medio: 'Perfil',
          fecha_documento: '2026-12-20',
          revisada_por: 'Lucas Sarmiento',
          revisada_en: '2026-12-21T10:00:00Z',
        },
      ],
    }),
    publicado_en: '2026-12-21T12:00:00Z',
    creado_en: '2026-12-21T10:00:00Z',
  });

  const parts = partitionReportSources(sampleReport.sources);
  assert.deepEqual(parts.primarySources.map((s) => s.outlet), ['NOAA', 'NOAA']);
  assert.deepEqual(parts.coverageSources.map((s) => s.outlet), ['Perfil']);
  assert.equal(hasVerifiedPrimarySources(sampleReport), true);

  const homeSource = await readFile(join(root, 'src/app/page.tsx'), 'utf8');
  assert.match(homeSource, /leadPrimary\.map/);
  assert.match(homeSource, /Cobertura analizada:/);
  assert.doesNotMatch(homeSource, /lead\?\.sources\[0\]/);
  assert.doesNotMatch(homeSource, /lead\.sources\.map/);

  const footerSource = await readFile(join(root, 'src/components/SiteChrome.tsx'), 'utf8');
  assert.doesNotMatch(footerSource, /basado en fuentes primarias verificadas/i);
  assert.doesNotMatch(footerSource, /revisión editorial humana/i);

  const reportPageSource = await readFile(join(root, 'src/app/informes/[fecha]/page.tsx'), 'utf8');
  assert.match(reportPageSource, /primaryVerified && humanReviewed/);
  assert.match(reportPageSource, /<ContrastBadge/);
  assert.match(reportPageSource, /robots:\s*\{\s*index:\s*false,\s*follow:\s*false/);

  // Meta descriptions <= 155 chars, sin autoelogios y oración completa.
  const desc = buildMetaDescription(
    'Un análisis riguroso sobre cómo el medio presentó cifras sin sustento y una segunda oración que supera ampliamente el límite permitido por los buscadores actuales.',
    '',
    155,
  );
  assert.ok(desc.length <= 155);
  assert.doesNotMatch(desc, /an[aá]lisis riguroso/i);
  assert.match(desc, /[.!?]$/);
});

test('Punto 5: dry-run audit clasifica Eastwod obituario en verificar sin modificar datos', () => {
  const rows = evaluatePublishedInformesDryRun(
    [
      {
        id: 'a1',
        slug: 'obituario-perfil-clint-eastwood',
        titulo: 'Un descuido de redacción en el obituario de Perfil sobre Clint Eastwood',
        formato: 'nota_breve',
        genero: 'noticia_dura',
        genero_pieza: 'entretenimiento_celebridades',
        fuentes: [
          {
            url: 'https://www.perfil.com/nota-eastwood',
            clase: 'cobertura_analizada',
            organismo_o_medio: 'Perfil',
            revisada_por: 'Redacción El Irónico',
          },
        ],
        criticas: [],
        publicado_en: '2026-12-22T12:00:00Z',
      },
    ],
    { now: new Date('2026-12-24T00:00:00Z') },
  );
  assert.equal(rows[0]?.recomendacion, 'verificar');
  assert.ok(rows[0]?.reglasIncumplidas.includes('3a'));
  assert.ok(rows[0]?.reglasIncumplidas.includes('3b'));
  assert.ok(rows[0]?.reglasIncumplidas.includes('3c'));
  assert.ok(rows[0]?.reglasIncumplidas.includes('3f'));
});

test('Punto 2 reproducción exacta en servidor: publicar nota breve sin fuente primaria revisada falla en evaluateInformeForPublication', () => {
  const base = validBaseNotes();
  const perfilOnly = base.fuentes[1]!;
  const res = evaluateInformeForPublication({
    informe: {
      id: '2f14b6f9-a3c7-4f57-b4b1-637622c2d11f',
      titulo: 'Auditoría de la cobertura sobre Clint Eastwood en Perfil',
      formato: 'nota_breve',
      genero: 'noticia_dura',
      genero_pieza: 'entretenimiento_celebridades',
      bajada: 'Lectura sin fuente primaria externa.',
      analisis: JSON.stringify({
        formato: 'nota_breve',
        titulo: 'Auditoría de la cobertura sobre Clint Eastwood en Perfil',
        bajada: 'Lectura sin fuente primaria externa.',
        parrafos: validNotaBreveParrafos,
      }),
    },
    notas: {
      formato: 'nota_breve',
      genero: 'noticia_dura',
      genero_pieza: 'noticia_dura',
      observaciones: base.observaciones,
      que_falta: base.que_falta,
      editor: 'Lucas Sarmiento',
    },
    fuentes: [
      {
        ...perfilOnly,
        organismo_o_medio: 'Perfil',
        revisada_por: 'Lucas Sarmiento',
      },
    ],
    citas: base.citas,
    cifras: base.cifras,
    criticas: base.criticas,
    recentOutlets: [],
    aperturasPrevias: [],
  });
  assert.equal(res.ok, false);
  if (!res.ok) {
    assert.ok(res.validationErrors.some((e) => /fuente primaria/i.test(e)));
  }
});

test('Punto 4: todas las páginas públicas estáticas tienen descripciones <= 155 caracteres como oración completa y sin autoelogios', async () => {
  const files = [
    'src/app/apoyar/page.tsx',
    'src/app/contacto/page.tsx',
    'src/app/correcciones/page.tsx',
    'src/app/informes/page.tsx',
    'src/app/metodologia/page.tsx',
    'src/app/newsletter/page.tsx',
    'src/app/privacidad/page.tsx',
    'src/app/sobre/page.tsx',
    'src/app/terminos/page.tsx',
  ];
  const { SITE_META_DESCRIPTION } = await import('../src/lib/seo-config');
  assert.ok(SITE_META_DESCRIPTION.length <= 155, `layout SITE_META_DESCRIPTION exceeds 155 chars (${SITE_META_DESCRIPTION.length})`);
  assert.match(SITE_META_DESCRIPTION, /[.!?]$/, 'layout SITE_META_DESCRIPTION must end as complete sentence');
  assert.doesNotMatch(SITE_META_DESCRIPTION, /an[aá]lisis riguroso/i, 'layout SITE_META_DESCRIPTION must not contain self-praise');
  for (const relPath of files) {
    const src = await readFile(join(root, relPath), 'utf8');
    const matches = [...src.matchAll(/description:\s*'([^']+)'/g)];
    assert.ok(matches.length >= 1, `${relPath} missing static description`);
    for (const m of matches) {
      const desc = m[1]!;
      assert.ok(desc.length <= 155, `${relPath} description exceeds 155 chars (${desc.length}): ${desc}`);
      assert.match(desc, /[.!?]$/, `${relPath} description must end as complete sentence: ${desc}`);
      assert.doesNotMatch(desc, /an[aá]lisis riguroso/i, `${relPath} must not contain self-praise`);
    }
  }
});
