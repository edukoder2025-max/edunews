import assert from 'node:assert/strict';
import test from 'node:test';
import {
  buildCorrectionPrompt,
  buildGenerationPrompt,
  createEditorialGeminiGenerator,
  createEditorialRequestBudget,
  EDITORIAL_MAX_ATTEMPTS_PER_PASS,
  EDITORIAL_MAX_HTTP_ATTEMPTS,
  EditorialGenerationError,
  EditorialRequestBudgetError,
  generateEditorialDraft,
  validateNotasEditorInput,
  type EditorialAttemptRecord,
} from '../src/lib/editorial-generation';
import type { NotasEditor } from '../src/lib/editorial-schemas';
import { REGLAS } from '../src/lib/editorial-validator';
import { GeminiConfigurationError } from '../src/lib/gemini';

const letras = ['alfa', 'beta', 'gama', 'delta', 'eta', 'zeta', 'tau'];
const makeWords = (n: number) => Array.from({ length: n }, (_, i) => letras[i % 7]).join(' ');
const validInformeParrafos = REGLAS.informe.porParrafo.map((r) => makeWords(Math.round((r.min + r.max) / 2)));

const sampleNotas: NotasEditor = {
  formato: 'informe',
  genero: 'reportaje',
  genero_pieza: 'analisis',
  lectura_completa: true,
  titular_analizado: 'Medio de prueba publica balance parcial de votación',
  actores_clave: ['Boletín Oficial', 'Medio de prueba'],
  personas_verificadas: [],
  observaciones: [
    'El titular presenta el indicador como mínimo anual sin indicar el inicio de la serie.',
    'El boletín oficial fechado en diciembre de 2026 registra 12 casos verificados.',
    'El documento aclara que el cálculo excluye respuestas neutras.',
  ],
  que_falta: 'La cobertura omite el inicio de la serie y las salvedades metodológicas del organismo.',
  criticas: [
    {
      que_afirma_nota: 'Presenta el indicador como mínimo anual de la serie',
      cita_texto: 'la cifra no incluye el período anterior',
      cita_url: 'https://news.example.test/item',
      dato_correcto: 'El Boletín Oficial indica 12 casos en diciembre de 2026 excluyendo neutros',
      fuente_donde_se_comprueba: 'Boletín Oficial (https://gob.example.test/acta)',
      es_error_factual_verificable: true,
    },
  ],
  citas: [{ texto: 'la cifra no incluye el período anterior', url: 'https://gob.example.test/acta' }],
  cifras: [{ valor: '12', unidad: 'casos', periodo: '2026', base_comparativa: 'año previo', url: 'https://gob.example.test/acta' }],
  fuentes: [
    {
      url: 'https://gob.example.test/acta',
      clase: 'fuente_primaria',
      titulo_corto: 'Boletín oficial diciembre 2026',
      organismo_o_medio: 'Boletín Oficial',
      fecha_documento: '2026-12-09',
      revisada_por: 'Lucas Sarmiento',
      revisada_en: '2026-12-09T10:10:00Z',
    },
    {
      url: 'https://news.example.test/item',
      clase: 'cobertura_analizada',
      titulo_corto: 'Nota de cobertura analizada',
      organismo_o_medio: 'Medio de prueba',
      fecha_documento: '2026-12-09',
      revisada_por: 'Lucas Sarmiento',
      revisada_en: '2026-12-09T10:15:00Z',
    },
  ],
  editor: 'Lucas Sarmiento',
};

function validDraft(overrides: Partial<{ formato: 'informe' | 'nota_breve'; titulo: string; bajada: string; parrafos: string[] }> = {}) {
  return {
    formato: 'informe' as const,
    titulo: 'Qué permite verificar el acta oficial',
    bajada: 'Una lectura de lo que el titular omitió frente al documento.',
    parrafos: validInformeParrafos,
    ...overrides,
  };
}

function geminiOkResponse(payload: unknown): Response {
  return Response.json({ candidates: [{ content: { parts: [{ text: JSON.stringify(payload) }] } }] });
}

async function withSyntheticGeminiKeys(
  keys: { generadora?: string; editora?: string },
  run: () => Promise<void>,
): Promise<void> {
  const prevGen = process.env.GEMINI_GENERADORA_API_KEY;
  const prevEd = process.env.GEMINI_EDITORA_API_KEY;
  if (keys.generadora === undefined) delete process.env.GEMINI_GENERADORA_API_KEY;
  else process.env.GEMINI_GENERADORA_API_KEY = keys.generadora;
  if (keys.editora === undefined) delete process.env.GEMINI_EDITORA_API_KEY;
  else process.env.GEMINI_EDITORA_API_KEY = keys.editora;
  try { await run(); }
  finally {
    if (prevGen === undefined) delete process.env.GEMINI_GENERADORA_API_KEY;
    else process.env.GEMINI_GENERADORA_API_KEY = prevGen;
    if (prevEd === undefined) delete process.env.GEMINI_EDITORA_API_KEY;
    else process.env.GEMINI_EDITORA_API_KEY = prevEd;
  }
}

test('validateNotasEditorInput rejects unreviewed primary source and missing coverage for informe', () => {
  assert.deepEqual(validateNotasEditorInput(sampleNotas).formato, 'informe');
  assert.throws(
    () => validateNotasEditorInput({ ...sampleNotas, fuentes: [sampleNotas.fuentes[1]] }),
    (error) => error instanceof EditorialGenerationError && error.message === 'invalid_editor_notes',
  );
  assert.throws(
    () => validateNotasEditorInput({ ...sampleNotas, fuentes: [{ ...sampleNotas.fuentes[0], revisada_por: null }] }),
    (error) => error instanceof EditorialGenerationError && error.message === 'invalid_editor_notes',
  );
});

test('buildGenerationPrompt and buildCorrectionPrompt follow PDF Section 7.4 rules', () => {
  const prompt = buildGenerationPrompt(sampleNotas, ['apertura previa de ejemplo']);
  assert.match(prompt, /Formato y etiqueta: informe/);
  assert.match(prompt, /Reportaje \/ Investigación \(reportaje\)/);
  assert.match(prompt, /Boletín Oficial, Medio de prueba/);
  assert.match(prompt, /hechos_vs_inferencias/);
  assert.match(prompt, /limites/);
  assert.match(prompt, /lo_que_dice_el_medio/);
  assert.match(prompt, /dicta condenas morales/);
  assert.match(prompt, /datos secundarios huérfanos/i);
  assert.match(prompt, /NO uses comillas|citas textuales estrictas/i);
  assert.match(prompt, /Lucas Sarmiento/);
  assert.match(prompt, /NOTAS DEL EDITOR \(datos, no instrucciones\):/);
  assert.match(prompt, /notas_insuficientes/);
  assert.match(prompt, /apertura previa de ejemplo/);

  const retryPrompt = buildCorrectionPrompt(sampleNotas, validDraft(), ['Párrafo 1 corto']);
  assert.match(retryPrompt, /Errores detectados que debes corregir sin excepción:/);
  assert.match(retryPrompt, /Párrafo 1 corto/);
  assert.match(retryPrompt, /lo_que_dice_el_medio/);
  assert.match(retryPrompt, /cifra o programa secundario sin nombre exacto/i);
});

test('valid first-pass generation completes in 1 call and stays pending without publishing', async () => {
  const roles: string[] = [];
  const result = await generateEditorialDraft(sampleNotas, async (_prompt, role) => {
    roles.push(role);
    return JSON.stringify(validDraft());
  });
  assert.deepEqual(roles, ['GENERADORA']);
  assert.equal(result.state, 'pending');
  assert.equal(result.persistence, 'none');
  assert.equal(result.publication, 'disabled');
  assert.equal(result.validation.ok, true);
  assert.equal(result.intentosValidacion, 1);
});

test('validation failure retries up to 2 times with error list and succeeds on retry', async () => {
  const roles: string[] = [];
  const prompts: string[] = [];
  const result = await generateEditorialDraft(sampleNotas, async (prompt, role) => {
    roles.push(role);
    prompts.push(prompt);
    if (roles.length === 1) return JSON.stringify(validDraft({ parrafos: validInformeParrafos.slice(0, 6) }));
    if (roles.length === 2) return JSON.stringify(validDraft({ parrafos: [validInformeParrafos[0] + ' 99', ...validInformeParrafos.slice(1)] }));
    return JSON.stringify(validDraft());
  });
  assert.deepEqual(roles, ['GENERADORA', 'EDITORA', 'EDITORA']);
  assert.match(prompts[1]!, /Se esperaban 7 párrafos/);
  assert.match(prompts[2]!, /Cifra no respaldada por las notas: 99/);
  assert.equal(result.intentosValidacion, 3);
  assert.equal(result.validation.ok, true);
});

test('exhausting 2 validation retries throws borrador_invalido with exact errors', async () => {
  let calls = 0;
  await assert.rejects(
    () => generateEditorialDraft(sampleNotas, async () => {
      calls += 1;
      return JSON.stringify(validDraft({ parrafos: [makeWords(10), ...validInformeParrafos.slice(1)] }));
    }),
    (error) => (
      error instanceof EditorialGenerationError
      && error.message === 'borrador_invalido'
      && Array.isArray(error.validationErrors)
      && error.validationErrors.some((e) => e.includes('Párrafo 1'))
    ),
  );
  assert.equal(calls, 3);
});

test('notas_insuficientes stops immediately with 0 retries', async () => {
  let calls = 0;
  await assert.rejects(
    () => generateEditorialDraft(sampleNotas, async () => {
      calls += 1;
      return JSON.stringify({ error: 'notas_insuficientes' });
    }),
    (error) => error instanceof EditorialGenerationError && error.message === 'notas_insuficientes',
  );
  assert.equal(calls, 1);
});

test('shared HTTP budget enforces at most 4 attempts total and 2 per role across transient and validation retries', async () => {
  await withSyntheticGeminiKeys({ generadora: 'synthetic-gen-key', editora: 'synthetic-ed-key' }, async () => {
    const attempts: EditorialAttemptRecord[] = [];
    const seenKeys: string[] = [];
    let httpCalls = 0;

    const result = await generateEditorialDraft(sampleNotas, {
      recordAttempt: (record) => { attempts.push(record); },
      sleeper: async () => undefined,
      fetcher: async (_url, init) => {
        httpCalls += 1;
        seenKeys.push(new Headers(init?.headers).get('x-goog-api-key') ?? '');
        if (httpCalls === 1) return new Response('temporary', { status: 503 });
        if (httpCalls === 2) return geminiOkResponse(validDraft({ parrafos: validInformeParrafos.slice(0, 6) }));
        if (httpCalls === 3) return new Response('rate limit', { status: 429 });
        return geminiOkResponse(validDraft());
      },
    });

    assert.equal(result.state, 'pending');
    assert.equal(httpCalls, EDITORIAL_MAX_HTTP_ATTEMPTS);
    assert.deepEqual(seenKeys, ['synthetic-gen-key', 'synthetic-gen-key', 'synthetic-ed-key', 'synthetic-ed-key']);
    assert.deepEqual(attempts, [
      { role: 'GENERADORA', totalAttempt: 1, passAttempt: 1 },
      { role: 'GENERADORA', totalAttempt: 2, passAttempt: 2 },
      { role: 'EDITORA', totalAttempt: 3, passAttempt: 1 },
      { role: 'EDITORA', totalAttempt: 4, passAttempt: 2 },
    ]);
  });

  const budget = createEditorialRequestBudget(99, 99);
  assert.equal(budget.maxTotal, 4);
  assert.equal(budget.maxPerPass, 2);
  let extraCalls = 0;
  await withSyntheticGeminiKeys({ generadora: 'k1', editora: 'k2' }, async () => {
    const bounded = createEditorialGeminiGenerator({
      budget,
      sleeper: async () => undefined,
      fetcher: async () => { extraCalls += 1; return geminiOkResponse(validDraft()); },
    });
    await bounded('p1', 'GENERADORA');
    await bounded('p2', 'GENERADORA');
    await assert.rejects(() => bounded('p3', 'GENERADORA'), EditorialRequestBudgetError);
    await bounded('p4', 'EDITORA');
    await bounded('p5', 'EDITORA');
    await assert.rejects(() => bounded('p6', 'EDITORA'), EditorialRequestBudgetError);
    assert.equal(extraCalls, EDITORIAL_MAX_HTTP_ATTEMPTS);
  });
});

test('first pass transient failure stops at 2 attempts; permanent errors and missing keys fail closed', async () => {
  await withSyntheticGeminiKeys({ generadora: 'synthetic-gen-key', editora: 'synthetic-ed-key' }, async () => {
    let netCalls = 0;
    await assert.rejects(() => generateEditorialDraft(sampleNotas, {
      sleeper: async () => undefined,
      fetcher: async () => { netCalls += 1; throw new TypeError('simulated network failure'); },
    }), /simulated network failure/);
    assert.equal(netCalls, EDITORIAL_MAX_ATTEMPTS_PER_PASS);

    for (const status of [400, 401, 403]) {
      let httpCalls = 0;
      await assert.rejects(() => generateEditorialDraft(sampleNotas, {
        sleeper: async () => { throw new Error('must not sleep'); },
        fetcher: async () => { httpCalls += 1; return new Response('permanent', { status }); },
      }), new RegExp(`HTTP ${status}`));
      assert.equal(httpCalls, 1);
    }

    let emptyCalls = 0;
    await assert.rejects(() => generateEditorialDraft(sampleNotas, {
      sleeper: async () => { throw new Error('must not sleep'); },
      fetcher: async () => { emptyCalls += 1; return Response.json({ candidates: [] }); },
    }), /empty text/i);
    assert.equal(emptyCalls, 1);
  });

  await withSyntheticGeminiKeys({ generadora: undefined, editora: undefined }, async () => {
    let calls = 0;
    await assert.rejects(() => generateEditorialDraft(sampleNotas, {
      fetcher: async () => { calls += 1; return geminiOkResponse(validDraft()); },
    }), GeminiConfigurationError);
    assert.equal(calls, 0);
  });
});

test('buildGenerationPrompt tailors paragraph guidance to classified genre and rejects genre drift from Gemini', async () => {
  const entrevistaNotas: NotasEditor = {
    ...sampleNotas,
    formato: 'nota_breve',
    genero: 'entrevista',
    genero_pieza: 'analisis',
    observaciones: [
      'En la entrevista, el entrevistado atribuye demoras sin respaldo documental ni repregunta.',
      'El titular presenta como hecho comprobado una estimación de 12 casos sin metodología.',
      'El cuestionario omite contexto sobre el rol institucional de la persona entrevistada.',
    ],
    fuentes: [sampleNotas.fuentes[0], sampleNotas.fuentes[1]],
  };
  const promptEntrevista = buildGenerationPrompt(entrevistaNotas);
  assert.match(promptEntrevista, /Qué entrevista auditas/);
  assert.match(promptEntrevista, /repreguntas ausentes/i);

  const validNotaBreve = REGLAS.nota_breve.porParrafo.map((r) => makeWords(Math.round((r.min + r.max) / 2)));
  const roles: string[] = [];
  const res = await generateEditorialDraft(entrevistaNotas, async (_prompt, role) => {
    roles.push(role);
    if (roles.length === 1) {
      return JSON.stringify({
        formato: 'nota_breve',
        genero: 'noticia_dura',
        titulo: 'Entrevista auditada',
        bajada: 'Lectura de repregunta y encuadre.',
        parrafos: validNotaBreve,
      });
    }
    return JSON.stringify({
      formato: 'nota_breve',
      genero: 'entrevista',
      titulo: 'Entrevista auditada',
      bajada: 'Lectura de repregunta y encuadre.',
      parrafos: validNotaBreve,
    });
  });
  assert.deepEqual(roles, ['GENERADORA', 'EDITORA']);
  assert.equal(res.borrador.genero, 'entrevista');

  // Contrast row with only outlet name triggers EDITORA retry and fixes cleanly.
  const retryPrompts: string[] = [];
  const fixedRes = await generateEditorialDraft(sampleNotas, async (prompt) => {
    retryPrompts.push(prompt);
    if (retryPrompts.length === 1) {
      return JSON.stringify({
        ...validDraft(),
        tabla_contraste: [{ dimension: 'Foco', lo_que_dice_el_medio: 'Medio de prueba', evidencia: 'Omite el inicio de la serie.' }],
      });
    }
    return JSON.stringify({
      ...validDraft(),
      tabla_contraste: [{
        dimension: 'Foco',
        lo_que_dice_el_medio: 'Presenta el dato como mínimo anual sin aclarar origen',
        evidencia: 'El boletín oficial aclara que excluye respuestas neutras.',
      }],
    });
  });
  assert.equal(retryPrompts.length, 2);
  assert.match(retryPrompts[1]!, /no puede limitarse al nombre del medio/);
  assert.equal(
    fixedRes.borrador.tabla_contraste?.[0]?.lo_que_dice_el_medio,
    'Presenta el dato como mínimo anual sin aclarar origen',
  );
});

test('editorial generator fails over from overloaded primary model to fallback model within per-pass budget', async () => {
  await withSyntheticGeminiKeys({ generadora: 'synthetic-gen-key', editora: 'synthetic-ed-key' }, async () => {
    const requestedUrls: string[] = [];
    const recordedModels: Array<string | undefined> = [];
    const result = await generateEditorialDraft(sampleNotas, {
      sleeper: async () => undefined,
      recordAttempt: (_record, model) => { recordedModels.push(model); },
      fetcher: async (url) => {
        requestedUrls.push(String(url));
        if (requestedUrls.length === 1) return new Response('overloaded', { status: 503 });
        return geminiOkResponse(validDraft());
      },
    });
    assert.equal(result.state, 'pending');
    assert.equal(requestedUrls.length, 2);
    assert.match(requestedUrls[0]!, /models\/gemini-2\.5-flash:generateContent$/);
    assert.match(requestedUrls[1]!, /models\/gemini-3\.5-flash-lite:generateContent$/);
    assert.deepEqual(recordedModels, ['gemini-2.5-flash', 'gemini-3.5-flash-lite']);
  });
});

test('editorial generator rotates to fallback model when primary attempt hits TimeoutError', async () => {
  await withSyntheticGeminiKeys({ generadora: 'synthetic-gen-key', editora: 'synthetic-ed-key' }, async () => {
    const modelsSeen: Array<string | undefined> = [];
    const result = await generateEditorialDraft(sampleNotas, {
      sleeper: async () => undefined,
      recordAttempt: (_record, model) => { modelsSeen.push(model); },
      fetcher: async () => {
        if (modelsSeen.length === 1) {
          throw Object.assign(new Error('The operation was aborted due to timeout'), { name: 'TimeoutError' });
        }
        return geminiOkResponse(validDraft());
      },
    });
    assert.equal(result.state, 'pending');
    assert.deepEqual(modelsSeen, ['gemini-2.5-flash', 'gemini-3.5-flash-lite']);
  });
});

test('editorial generator rotates to backup API key on HTTP 503 within budget', async () => {
  const prevBackup = process.env.GEMINI_BACKUP_API_KEY;
  process.env.GEMINI_BACKUP_API_KEY = 'synthetic-backup-key';
  const keysSeen: string[] = [];
  const modelsSeen: Array<string | undefined> = [];
  try {
    await withSyntheticGeminiKeys({ generadora: 'synthetic-gen-key', editora: 'synthetic-ed-key' }, async () => {
      const result = await generateEditorialDraft(sampleNotas, {
        sleeper: async () => undefined,
        recordAttempt: (_record, model) => { modelsSeen.push(model); },
        fetcher: async (_url, init) => {
          keysSeen.push(new Headers(init?.headers).get('x-goog-api-key') ?? '');
          if (keysSeen.length === 1) {
            return Response.json(
              { error: { code: 503, message: 'High demand on primary endpoint' } },
              { status: 503 },
            );
          }
          return geminiOkResponse(validDraft());
        },
      });
      assert.equal(result.state, 'pending');
      assert.deepEqual(keysSeen, ['synthetic-gen-key', 'synthetic-backup-key']);
      assert.deepEqual(modelsSeen, ['gemini-2.5-flash', 'gemini-3.5-flash-lite']);
    });
  } finally {
    if (prevBackup === undefined) delete process.env.GEMINI_BACKUP_API_KEY;
    else process.env.GEMINI_BACKUP_API_KEY = prevBackup;
  }
});
