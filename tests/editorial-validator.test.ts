import assert from 'node:assert/strict';
import test from 'node:test';
import { BorradorSchema, construirTextoNotas, NotasEditorSchema } from '../src/lib/editorial-schemas';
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
  observaciones: [
    'El titular presenta el dato como récord sin aclarar el período.',
    'El boletín oficial publicado el 2026-12-10 informa 12 casos registrados.',
    'El informe aclara que la serie comenzó en 2025.',
  ],
  que_falta: 'La cobertura omite la fecha de inicio de la serie y la salvedad metodológica.',
  citas: [{ texto: 'la cifra no incluye el período anterior', url: 'https://ejemplo.gob.ar/doc' }],
  cifras: [{ valor: '12', unidad: 'casos', periodo: '2026', base_comparativa: 'sin base previa', url: 'https://ejemplo.gob.ar/doc' }],
  fuentes: [
    {
      url: 'https://ejemplo.gob.ar/doc',
      clase: 'fuente_primaria' as const,
      titulo_corto: 'Boletín Oficial diciembre 2026',
      organismo_o_medio: 'Organismo Oficial',
      fecha_documento: '2026-12-10',
      revisada_por: 'Redacción El Irónico',
      revisada_en: '2026-12-23T05:00:00Z',
    },
    {
      url: 'https://diario.example.com/nota',
      clase: 'cobertura_analizada' as const,
      titulo_corto: 'Cobertura de prueba sobre el dato',
      organismo_o_medio: 'Diario Ejemplo',
      fecha_documento: '2026-12-11',
      revisada_por: 'Redacción El Irónico',
      revisada_en: '2026-12-23T05:00:00Z',
    },
  ],
  editor: 'Redacción El Irónico',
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
