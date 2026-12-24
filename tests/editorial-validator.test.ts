import assert from 'node:assert/strict';
import test from 'node:test';
import {
  BorradorSchema,
  construirTextoNotas,
  normalizeTablaContrasteRow,
  NotasEditorGeneracionSchema,
  NotasEditorSchema,
  sanitizeSourceUrl,
  sugerirGeneroPorTitular,
} from '../src/lib/editorial-schemas';
import { contarPalabras, REGLAS, validarBorrador } from '../src/lib/editorial-validator';

const letras = ['alfa', 'beta', 'gama', 'delta', 'eta', 'zeta', 'tau'];
const rel = (n: number) => Array.from({ length: n }, (_, i) => letras[i % 7]).join(' ');
const rangos = REGLAS.informe.porParrafo;
const buenos = rangos.map((r) => rel(Math.round((r.min + r.max) / 2)));
const notas = {
  citas: [{ texto: 'la cifra no incluye el período anterior', url: 'https://ejemplo.gob.ar/doc' }],
  textoNotas: 'informe 2026 mostró 12 casos',
};
const base = {
  formato: 'informe' as const,
  titulo: 'Qué falta en la cobertura de un dato',
  bajada: 'Una lectura de lo que el titular omite.',
  parrafos: buenos,
};

// All 13 reference tests from PDF Section 7.5:
test('PDF 7.5: borrador correcto pasa', () => {
  assert.equal(validarBorrador(base, notas).ok, true);
});

test('PDF 7.5: falla con 6 párrafos', () => {
  assert.equal(validarBorrador({ ...base, parrafos: buenos.slice(0, 6) }, notas).ok, false);
});

test('PDF 7.5: falla con párrafo corto', () => {
  assert.equal(validarBorrador({ ...base, parrafos: [rel(10), ...buenos.slice(1)] }, notas).ok, false);
});

test('PDF 7.5: falla con frase prohibida', () => {
  assert.equal(validarBorrador({ ...base, parrafos: [buenos[0] + ' pendiente de revisión', ...buenos.slice(1)] }, notas).ok, false);
});

test('PDF 7.5: falla con apertura prohibida', () => {
  assert.equal(validarBorrador({ ...base, parrafos: ['El presente análisis ' + buenos[0], ...buenos.slice(1)] }, notas).ok, false);
});

test('PDF 7.5: falla con cita no cargada', () => {
  assert.equal(validarBorrador({ ...base, parrafos: [buenos[0] + ' dijo "algo que nadie cargó"', ...buenos.slice(1)] }, notas).ok, false);
});

test('PDF 7.5: pasa con cita cargada', () => {
  const res = validarBorrador({ ...base, parrafos: [buenos[0] + ' y señaló "la cifra no incluye el período anterior"', ...buenos.slice(1)] }, notas);
  assert.equal(res.errores.every((e) => !e.includes('Cita')), true);
});

test('PDF 7.5: falla con cifra inventada', () => {
  assert.equal(validarBorrador({ ...base, parrafos: [buenos[0] + ' con 99 casos', ...buenos.slice(1)] }, notas).ok, false);
});

test('PDF 7.5: pasa con cifra de las notas', () => {
  const res = validarBorrador({ ...base, parrafos: [buenos[0] + ' con 12 casos', ...buenos.slice(1)] }, notas);
  assert.equal(res.errores.every((e) => !e.includes('Cifra')), true);
});

test('PDF 7.5: falla por acusación de intención', () => {
  assert.equal(validarBorrador({ ...base, parrafos: [buenos[0] + ' el medio miente', ...buenos.slice(1)] }, notas).ok, false);
});

test('PDF 7.5: falla por apertura repetida', () => {
  const apertura = buenos[0]!.split(' ').slice(0, 12).join(' ');
  assert.equal(validarBorrador(base, notas, [apertura]).ok, false);
});

test('PDF 7.5: falla con cita de 16 palabras', () => {
  const largaCita = Array.from({ length: 16 }, (_, i) => letras[i % 7] + 'x').join(' ');
  const notasLarga = { citas: [{ texto: largaCita, url: 'https://x.test' }], textoNotas: '' };
  assert.equal(validarBorrador({ ...base, parrafos: [buenos[0] + ` "${largaCita}"`, ...buenos.slice(1)] }, notasLarga).ok, false);
});

test('PDF 7.5: contarPalabras', () => {
  assert.equal(contarPalabras('uno dos tres'), 3);
  assert.equal(contarPalabras('   '), 0);
});

// Additional Zod schema and nota_breve coverage:
const validInformeNotas = {
  formato: 'informe' as const,
  genero_pieza: 'noticia_dura' as const,
  observaciones: [
    'El titular presenta el dato como récord sin aclarar el período.',
    'El boletín oficial publicado el 2026-12-10 informa 12 casos registrados.',
    'El informe aclara que la serie comenzó en 2025.',
  ],
  que_falta: 'La cobertura omite la fecha de inicio de la serie y la salvedad metodológica.',
  criticas: [
    {
      que_afirma_nota: 'Presenta la serie como récord histórico anual',
      cita_texto: 'la cifra no incluye el período anterior',
      cita_url: 'https://diario.example.com/nota',
      dato_correcto: 'El Boletín Oficial informa 12 casos registrados en 2026 desde inicio en 2025',
      fuente_donde_se_comprueba: 'Organismo Oficial (https://ejemplo.gob.ar/doc)',
      es_error_factual_verificable: true,
    },
  ],
  personas_verificadas: [],
  citas: [{ texto: 'la cifra no incluye el período anterior', url: 'https://ejemplo.gob.ar/doc' }],
  cifras: [{ valor: '12', unidad: 'casos', periodo: '2026', base_comparativa: 'sin base previa', url: 'https://ejemplo.gob.ar/doc' }],
  fuentes: [
    {
      url: 'https://ejemplo.gob.ar/doc',
      clase: 'fuente_primaria' as const,
      titulo_corto: 'Boletín Oficial diciembre 2026',
      organismo_o_medio: 'Organismo Oficial',
      fecha_documento: '2026-12-10',
      revisada_por: 'Lucas Sarmiento',
      revisada_en: '2026-12-23T05:00:00Z',
    },
    {
      url: 'https://diario.example.com/nota',
      clase: 'cobertura_analizada' as const,
      titulo_corto: 'Cobertura de prueba sobre el dato',
      organismo_o_medio: 'Diario Ejemplo',
      fecha_documento: '2026-12-11',
      revisada_por: 'Lucas Sarmiento',
      revisada_en: '2026-12-23T05:00:00Z',
    },
  ],
  editor: 'Lucas Sarmiento',
};

test('NotasEditorSchema enforces reviewed primary source, coverage for informe, and nota_breve limits', () => {
  assert.equal(NotasEditorSchema.safeParse(validInformeNotas).success, true);

  // Missing fuente_primaria
  assert.equal(
    NotasEditorSchema.safeParse({
      ...validInformeNotas,
      fuentes: [validInformeNotas.fuentes[1]],
    }).success,
    false,
  );

  // Unreviewed fuente_primaria (revisada_por === null)
  assert.equal(
    NotasEditorSchema.safeParse({
      ...validInformeNotas,
      fuentes: [{ ...validInformeNotas.fuentes[0], revisada_por: null, revisada_en: null }, validInformeNotas.fuentes[1]],
    }).success,
    false,
  );

  // Informe without cobertura_analizada
  assert.equal(
    NotasEditorSchema.safeParse({
      ...validInformeNotas,
      fuentes: [validInformeNotas.fuentes[0]],
    }).success,
    false,
  );

  // Nota breve allows primary source only, max 5 observations and max 3 citas
  const validNotaBreve = {
    ...validInformeNotas,
    formato: 'nota_breve' as const,
    fuentes: [validInformeNotas.fuentes[0]],
  };
  assert.equal(NotasEditorSchema.safeParse(validNotaBreve).success, true);

  assert.equal(
    NotasEditorSchema.safeParse({
      ...validNotaBreve,
      observaciones: Array.from({ length: 6 }, (_, i) => `Observación válida número ${i + 1} con detalle.`),
    }).success,
    false,
  );

  // Quote over 15 words rejected by schema
  assert.equal(
    NotasEditorSchema.safeParse({
      ...validInformeNotas,
      citas: [{ texto: Array.from({ length: 16 }, () => 'palabra').join(' '), url: 'https://ejemplo.gob.ar/doc' }],
    }).success,
    false,
  );

  // BorradorSchema rejects title > 90 chars
  assert.equal(BorradorSchema.safeParse({ ...base, titulo: 'a'.repeat(91) }).success, false);
});

test('nota_breve valid 4-paragraph draft passes validarBorrador and construirTextoNotas includes figures and dates', () => {
  const notaBreveParrafos = REGLAS.nota_breve.porParrafo.map((r) => rel(Math.round((r.min + r.max) / 2)));
  const parsed = NotasEditorSchema.parse({
    ...validInformeNotas,
    formato: 'nota_breve',
    fuentes: [validInformeNotas.fuentes[0]],
  });
  const res = validarBorrador(
    { formato: 'nota_breve', titulo: 'Nota breve válida sobre un dato', bajada: 'Una bajada propia concisa.', parrafos: notaBreveParrafos },
    { citas: parsed.citas, textoNotas: construirTextoNotas(parsed) },
  );
  assert.equal(res.ok, true);
  assert.match(construirTextoNotas(parsed), /2026-12-10/);
  assert.match(construirTextoNotas(parsed), /12 casos 2026/);
});

test('genre-aware guards reject interview balance complaints, opinion neutrality demands, and vague actors', () => {
  const entrevistaParrafos = REGLAS.nota_breve.porParrafo.map((r) => rel(Math.round((r.min + r.max) / 2)));
  const okEntrevista = validarBorrador(
    { formato: 'nota_breve', genero: 'entrevista', titulo: 'Entrevista auditada', bajada: 'Lectura de repregunta.', parrafos: entrevistaParrafos },
    { genero: 'entrevista', actoresClave: ['Flavia Liberona'], citas: [], textoNotas: 'Flavia Liberona' },
  );
  assert.equal(okEntrevista.ok, true);

  const badEntrevista = validarBorrador(
    {
      formato: 'nota_breve',
      genero: 'entrevista',
      titulo: 'Entrevista auditada',
      bajada: 'Lectura de repregunta.',
      parrafos: [`${entrevistaParrafos[0]} presenta una sola visión sin contracara`, ...entrevistaParrafos.slice(1)],
    },
    { genero: 'entrevista', actoresClave: ['Flavia Liberona'], citas: [], textoNotas: 'Flavia Liberona' },
  );
  assert.equal(badEntrevista.ok, false);
  assert.ok(badEntrevista.errores.some((e) => e.includes('Inconsistencia de género (entrevista)')));

  const badVague = validarBorrador(
    {
      formato: 'nota_breve',
      genero: 'entrevista',
      titulo: 'Entrevista auditada',
      bajada: 'Lectura de repregunta.',
      parrafos: [`${entrevistaParrafos[0]} una activista cuestionó ciertas autoridades`, ...entrevistaParrafos.slice(1)],
    },
    { genero: 'entrevista', actoresClave: ['Flavia Liberona'], citas: [], textoNotas: 'Flavia Liberona' },
  );
  assert.equal(badVague.ok, false);
  assert.ok(badVague.errores.some((e) => e.includes('Redacción vaga')));

  const badOpinion = validarBorrador(
    {
      formato: 'nota_breve',
      genero: 'opinion',
      titulo: 'Columna auditada',
      bajada: 'Lectura de datos base.',
      parrafos: [`${entrevistaParrafos[0]} sufre falta de neutralidad`, ...entrevistaParrafos.slice(1)],
    },
    { genero: 'opinion', citas: [], textoNotas: '' },
  );
  assert.equal(badOpinion.ok, false);
  assert.ok(badOpinion.errores.some((e) => e.includes('Inconsistencia de género (opinión)')));
});

test('nota_breve rejects cobertura_analizada without primary source, enforces Regla 0 & Paso 1 on generation, and cleans URLs', () => {
  const dirtyUrl = 'https://www.ciperchile.cl/2026/12/22/nota/?utm_source=rss&#038;utm_medium=rss&#038;id=42';
  assert.equal(sanitizeSourceUrl(dirtyUrl), 'https://www.ciperchile.cl/2026/12/22/nota/?id=42');

  assert.equal(sugerirGeneroPorTitular('Flavia Liberona de Fundación Terram: "Actuar dubitativo"'), 'entrevista');
  assert.equal(sugerirGeneroPorTitular('Investigación especial sobre contratos públicos'), 'reportaje');

  const notaBreveSinPrimaria = {
    formato: 'nota_breve' as const,
    genero: 'entrevista' as const,
    genero_pieza: 'analisis' as const,
    lectura_completa: true,
    titular_analizado: 'Flavia Liberona: "Actuar dubitativo"',
    actores_clave: ['Flavia Liberona', 'CIPER Chile'],
    personas_verificadas: [
      { nombre: 'Flavia Liberona', rol: 'Directora de Fundación Terram', fuente: 'CIPER Chile', es_figura_publica_central: true },
    ],
    observaciones: [
      'Falta repregunta ante imputaciones graves sin respaldo documental.',
      'El rango citado carece de metodología o estudio técnico verificable.',
      'No consulta impacto sanitario ni medidas oficiales vigentes.',
    ],
    que_falta: 'Falta repregunta concreta sobre vínculos y metodología económica citada.',
    criticas: [
      {
        que_afirma_nota: 'Atribuye el dato sin especificar metodología pública',
        cita_texto: 'el rango citado carece de respaldo',
        cita_url: 'https://www.ciperchile.cl/2026/12/22/nota/?id=42',
        dato_correcto: 'El registro público oficial aclara el método aplicado',
        fuente_donde_se_comprueba: 'Superintendencia del Medio Ambiente (https://www.sma.gob.cl/)',
        es_error_factual_verificable: true,
      },
    ],
    citas: [],
    cifras: [],
    fuentes: [
      {
        url: dirtyUrl,
        clase: 'cobertura_analizada' as const,
        titulo_corto: 'Flavia Liberona: Actuar dubitativo',
        organismo_o_medio: 'CIPER Chile',
        fecha_documento: '2026-12-22',
        revisada_por: 'Lucas Sarmiento',
        revisada_en: '2026-12-23T06:59:11.710Z',
      },
    ],
    editor: 'Lucas Sarmiento',
  };

  // Regla 3a: nota breve SIN fuente primaria debe fallar en ambos esquemas.
  assert.equal(NotasEditorGeneracionSchema.safeParse(notaBreveSinPrimaria).success, false);

  const notaBreveConPrimaria = {
    ...notaBreveSinPrimaria,
    fuentes: [
      {
        url: 'https://www.sma.gob.cl/resolucion-1',
        clase: 'fuente_primaria' as const,
        titulo_corto: 'Resolución oficial SMA 2026',
        organismo_o_medio: 'SMA',
        fecha_documento: '2026-12-22',
        revisada_por: 'Lucas Sarmiento',
        revisada_en: '2026-12-23T07:05:00.000Z',
      },
      ...notaBreveSinPrimaria.fuentes,
    ],
  };

  const parsed = NotasEditorGeneracionSchema.safeParse(notaBreveConPrimaria);
  assert.equal(parsed.success, true);
  if (parsed.success) {
    assert.equal(parsed.data.fuentes[1]?.url, 'https://www.ciperchile.cl/2026/12/22/nota/?id=42');
  }

  // Fails without lectura_completa === true (Regla 0)
  assert.equal(NotasEditorGeneracionSchema.safeParse({ ...notaBreveConPrimaria, lectura_completa: false }).success, false);
  // Fails without genero (Paso 1)
  assert.equal(NotasEditorGeneracionSchema.safeParse({ ...notaBreveConPrimaria, genero: undefined }).success, false);

  // URL + headline classifier heuristics
  assert.equal(sugerirGeneroPorTitular('Titular general', 'https://medio.example/opinion/columna-fiscal'), 'opinion');
  assert.equal(sugerirGeneroPorTitular('Diálogo abierto con autoridades', 'https://medio.example/entrevistas/123'), 'entrevista');
  assert.equal(sugerirGeneroPorTitular('En diálogo con la prensa, anunció medidas', 'https://medio.example/politica'), 'entrevista');
  assert.equal(sugerirGeneroPorTitular('Nuevo plan industrial', 'https://medio.example/brand-studio/plan'), 'gacetilla');

  // Expanded genre consistency guards (entrevista variants, noticia_dura, gacetilla)
  const sampleParrafos = REGLAS.nota_breve.porParrafo.map((r) => rel(Math.round((r.min + r.max) / 2)));
  assert.equal(
    validarBorrador(
      {
        formato: 'nota_breve',
        genero: 'entrevista',
        titulo: 'Entrevista con datos',
        bajada: 'Bajada concisa.',
        parrafos: [`${sampleParrafos[0]} sufre falta de otras voces`, ...sampleParrafos.slice(1)],
      },
      { genero: 'entrevista', citas: [], textoNotas: '' },
    ).errores.some((e) => e.includes('Inconsistencia de género (entrevista)')),
    true,
  );
  assert.equal(
    validarBorrador(
      {
        formato: 'nota_breve',
        genero: 'noticia_dura',
        titulo: 'Noticia de coyuntura',
        bajada: 'Bajada concisa.',
        parrafos: [`${sampleParrafos[0]} evidencia falta de análisis histórico extenso`, ...sampleParrafos.slice(1)],
      },
      { genero: 'noticia_dura', citas: [], textoNotas: '' },
    ).errores.some((e) => e.includes('Inconsistencia de género (noticia dura)')),
    true,
  );
  assert.equal(
    validarBorrador(
      {
        formato: 'nota_breve',
        genero: 'gacetilla',
        titulo: 'Contenido comercial',
        bajada: 'Bajada concisa.',
        parrafos: [`${sampleParrafos[0]} muestra falta de investigación profunda`, ...sampleParrafos.slice(1)],
      },
      { genero: 'gacetilla', citas: [], textoNotas: '' },
    ).errores.some((e) => e.includes('Inconsistencia de género (gacetilla)')),
    true,
  );
});

test('validator rejects outlet-only contrast rows, moral condemnations, and normalizes lo_que_dice_el_medio', () => {
  const parrafos = REGLAS.nota_breve.porParrafo.map((r) => rel(Math.round((r.min + r.max) / 2)));

  const normalizedNew = normalizeTablaContrasteRow({
    dimension: 'Enfoque',
    lo_que_dice_el_medio: 'Afirma que el gasto creció sin citar base',
    evidencia: 'El acta no detalla el acumulado previo',
  });
  assert.equal(normalizedNew?.lo_que_dice_el_medio, 'Afirma que el gasto creció sin citar base');

  const normalizedLegacy = normalizeTablaContrasteRow({
    dimension: 'Enfoque',
    medio: 'Sostiene una lectura parcial',
    evidencia: 'Falta documento oficial',
  });
  assert.equal(normalizedLegacy?.lo_que_dice_el_medio, 'Sostiene una lectura parcial');

  const outletOnly = validarBorrador(
    {
      formato: 'nota_breve',
      genero: 'noticia_dura',
      titulo: 'Auditoría sobre cobertura de coyuntura',
      bajada: 'Una bajada propia concisa.',
      parrafos,
      tabla_contraste: [
        { dimension: 'Foco', lo_que_dice_el_medio: 'CIPER Chile', evidencia: 'Sin documento adjunto' },
      ],
    },
    { genero: 'noticia_dura', mediosAnalizados: ['CIPER Chile'], citas: [], textoNotas: '' },
  );
  assert.equal(outletOnly.ok, false);
  assert.ok(outletOnly.errores.some((e) => e.includes('no puede limitarse al nombre del medio')));

  const validContrast = validarBorrador(
    {
      formato: 'nota_breve',
      genero: 'noticia_dura',
      titulo: 'Auditoría sobre cobertura de coyuntura',
      bajada: 'Una bajada propia concisa.',
      parrafos,
      tabla_contraste: [
        {
          dimension: 'Foco',
          lo_que_dice_el_medio: 'Afirma demoras sin fecha oficial de cierre',
          evidencia: 'No cita resolución vigente',
        },
      ],
    },
    { genero: 'noticia_dura', mediosAnalizados: ['CIPER Chile'], citas: [], textoNotas: '' },
  );
  assert.equal(validContrast.ok, true);

  const moralCondemn = validarBorrador(
    {
      formato: 'nota_breve',
      genero: 'noticia_dura',
      titulo: 'Auditoría sobre cobertura',
      bajada: 'Una bajada propia concisa.',
      parrafos: [...parrafos.slice(0, 3), `${parrafos[3]} parece dictar condenas morales sin contexto.`],
    },
    { genero: 'noticia_dura', citas: [], textoNotas: '' },
  );
  assert.equal(moralCondemn.ok, false);
  assert.ok(moralCondemn.errores.some((e) => e.includes('Atribución de intención')));
});
