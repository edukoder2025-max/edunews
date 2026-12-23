import assert from 'node:assert/strict';
import test from 'node:test';
import type { EditorialAttemptRecord } from '../src/lib/editorial-generation';
import { handleEditorialDraftGeneration, type EditorialDraftDependencies } from '../src/lib/editorial-draft-service';
import type { NotasEditor } from '../src/lib/editorial-schemas';
import { REGLAS } from '../src/lib/editorial-validator';

const letras = ['alfa', 'beta', 'gama', 'delta', 'eta', 'zeta', 'tau'];
const makeWords = (n: number) => Array.from({ length: n }, (_, i) => letras[i % 7]).join(' ');
const validInformeParrafos = REGLAS.informe.porParrafo.map((r) => makeWords(Math.round((r.min + r.max) / 2)));

const notas: NotasEditor = {
  formato: 'informe',
  genero: 'noticia_dura',
  lectura_completa: true,
  titular_analizado: 'Concejo deliberante aprueba presupuesto sin plazos',
  actores_clave: ['Concejo deliberante', 'Medio sintético'],
  observaciones: [
    'El titular del medio resume la resolución oficial omitiendo el plazo.',
    'El documento del Concejo fechado en diciembre de 2026 registra 12 casos.',
    'Las salvedades del anexo indican que el indicador no es definitivo.',
  ],
  que_falta: 'La cobertura no informa las salvedades metodológicas ni el plazo de vigencia.',
  citas: [{ texto: 'no incluye datos definitivos', url: 'https://gob.example.test/acta' }],
  cifras: [{ valor: '12', unidad: 'casos', periodo: '2026', base_comparativa: null, url: 'https://gob.example.test/acta' }],
  fuentes: [
    {
      url: 'https://gob.example.test/acta',
      clase: 'fuente_primaria',
      titulo_corto: 'Acta oficial diciembre 2026',
      organismo_o_medio: 'Concejo deliberante',
      fecha_documento: '2026-12-09',
      revisada_por: 'Redacción El Irónico',
      revisada_en: '2026-12-09T10:00:00Z',
    },
    {
      url: 'https://news.example.test/item',
      clase: 'cobertura_analizada',
      titulo_corto: 'Nota analizada de ejemplo',
      organismo_o_medio: 'Medio sintético',
      fecha_documento: '2026-12-09',
      revisada_por: 'Redacción El Irónico',
      revisada_en: '2026-12-09T10:05:00Z',
    },
  ],
  editor: 'Redacción El Irónico',
};

const validBorrador = {
  formato: 'informe' as const,
  titulo: 'Lo que el acta deja comprobar',
  bajada: 'Una lectura sobre lo que quedó fuera del titular.',
  parrafos: validInformeParrafos,
};

function request(body: unknown = notas) {
  return new Request('https://preview.example.test/api/admin/editorial/generate', {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify(body),
  });
}

function deps(output = validBorrador) {
  const writes: unknown[] = [];
  let generated = 0;
  const dependencies: EditorialDraftDependencies = {
    generate: async (input) => {
      generated += 1;
      return {
        state: 'pending',
        publication: 'disabled',
        persistence: 'none',
        borrador: output,
        notas: input,
        validation: {
          ok: true,
          errores: [],
          advertencias: [],
          metricas: { totalPalabras: 580, palabrasPorParrafo: output.parrafos.map(() => 80) },
        },
        intentosValidacion: 1,
      };
    },
    persist: async (record) => {
      writes.push(record);
      return { id: 'fixture-id' };
    },
  };
  return { dependencies, writes, generated: () => generated };
}

test('draft queue endpoint requires verified admin identity and allowed environment before generation', async () => {
  const fixture = deps();
  assert.equal((await handleEditorialDraftGeneration(request(), null, { VERCEL_ENV: 'preview', EDITORIAL_GENERATION_ENABLED: 'true' }, fixture.dependencies)).status, 401);
  assert.equal((await handleEditorialDraftGeneration(request(), 'admin@example.test', { VERCEL_ENV: 'development', EDITORIAL_GENERATION_ENABLED: 'true' }, fixture.dependencies)).status, 404);
  assert.equal((await handleEditorialDraftGeneration(request(), 'admin@example.test', { VERCEL_ENV: 'preview', EDITORIAL_GENERATION_ENABLED: 'false' }, fixture.dependencies)).status, 404);
  assert.equal(fixture.generated(), 0);
  assert.equal(fixture.writes.length, 0);

  const prodRes = await handleEditorialDraftGeneration(request(), 'admin@example.test', { VERCEL_ENV: 'production', EDITORIAL_GENERATION_ENABLED: 'true' }, fixture.dependencies);
  assert.equal(prodRes.status, 201);
  const prodBody = await prodRes.json() as { state: string; publication: string; formato: string };
  assert.equal(prodBody.state, 'pending');
  assert.equal(prodBody.publication, 'disabled');
  assert.equal(prodBody.formato, 'informe');
  assert.equal(fixture.generated(), 1);
  assert.equal(fixture.writes.length, 1);
});

test('incomplete editor notes are rejected with 400 before calling Gemini or persisting', async () => {
  const fixture = deps();
  const res = await handleEditorialDraftGeneration(
    request({ ...notas, fuentes: [notas.fuentes[1]] }),
    'admin@example.test',
    { VERCEL_ENV: 'preview', EDITORIAL_GENERATION_ENABLED: 'true' },
    fixture.dependencies,
  );
  assert.equal(res.status, 400);
  const body = await res.json() as { error: string; detalles: string[] };
  assert.equal(body.error, 'invalid_editor_notes');
  assert.ok(body.detalles.length > 0);
  assert.equal(fixture.generated(), 0);
  assert.equal(fixture.writes.length, 0);
});

test('valid fixture stores pending structured draft with notas, fuentes, citas, and cifras', async () => {
  const fixture = deps();
  const response = await handleEditorialDraftGeneration(request(), 'admin@example.test', { VERCEL_ENV: 'preview', EDITORIAL_GENERATION_ENABLED: 'true' }, fixture.dependencies);
  assert.equal(response.status, 201);
  const body = await response.json() as { id: string; state: string; publication: string; persistence: string; formato: string };
  assert.equal(body.id, 'fixture-id');
  assert.equal(body.state, 'pending');
  assert.equal(body.publication, 'disabled');
  assert.equal(body.persistence, 'supabase');
  assert.equal(body.formato, 'informe');

  const persisted = fixture.writes[0] as { estado: string; formato: string; bajada: string; analisis: string };
  assert.equal(persisted.estado, 'pending');
  assert.equal(persisted.formato, 'informe');
  assert.equal(persisted.bajada, validBorrador.bajada);
  const decoded = JSON.parse(persisted.analisis);
  assert.equal(decoded.parrafos.length, 7);
  assert.equal(decoded.fuentes.length, 2);
  assert.equal(decoded.citas.length, 1);
  assert.equal(decoded.cifras.length, 1);
});

test('oversized editorial request is rejected before generation or persistence', async () => {
  const fixture = deps();
  const body = ' '.repeat(256_001);
  const oversized = new Request('https://preview.example.test/api/admin/editorial/generate', {
    method: 'POST',
    headers: { 'content-type': 'application/json', 'content-length': String(body.length) },
    body,
  });
  const response = await handleEditorialDraftGeneration(oversized, 'admin@example.test', { VERCEL_ENV: 'preview', EDITORIAL_GENERATION_ENABLED: 'true' }, fixture.dependencies);
  assert.equal(response.status, 413);
  assert.equal(fixture.generated(), 0);
  assert.equal(fixture.writes.length, 0);
});

test('repeated opening from recent published informes fails validation after retries without persisting', async () => {
  const prevGen = process.env.GEMINI_GENERADORA_API_KEY;
  const prevEd = process.env.GEMINI_EDITORA_API_KEY;
  process.env.GEMINI_GENERADORA_API_KEY = 'synthetic-gen-key';
  process.env.GEMINI_EDITORA_API_KEY = 'synthetic-ed-key';
  const writes: unknown[] = [];
  const attempts: EditorialAttemptRecord[] = [];
  const repeatedOpening = validInformeParrafos[0]!.split(' ').slice(0, 12).join(' ');
  try {
    const response = await handleEditorialDraftGeneration(
      request(),
      'admin@example.test',
      { VERCEL_ENV: 'preview', EDITORIAL_GENERATION_ENABLED: 'true' },
      {
        sleeper: async () => undefined,
        getRecentAperturas: async () => [repeatedOpening],
        recordAttempt: (record) => { attempts.push(record); },
        fetcher: async () => Response.json({ candidates: [{ content: { parts: [{ text: JSON.stringify(validBorrador) }] } }] }),
        persist: async (record) => { writes.push(record); return { id: 'must-not-save' }; },
      },
    );
    assert.equal(response.status, 422);
    const body = await response.json() as { error: string; errores: string[]; persisted: boolean };
    assert.equal(body.error, 'borrador_invalido');
    assert.equal(body.persisted, false);
    assert.ok(body.errores.some((e) => e.includes('apertura repite')));
    assert.equal(attempts.length, 3);
    assert.equal(writes.length, 0);
  } finally {
    if (prevGen === undefined) delete process.env.GEMINI_GENERADORA_API_KEY;
    else process.env.GEMINI_GENERADORA_API_KEY = prevGen;
    if (prevEd === undefined) delete process.env.GEMINI_EDITORA_API_KEY;
    else process.env.GEMINI_EDITORA_API_KEY = prevEd;
  }
});

test('disabled generation or missing Gemini keys never call provider, record attempts, or persist', async () => {
  const prevGen = process.env.GEMINI_GENERADORA_API_KEY;
  const prevEd = process.env.GEMINI_EDITORA_API_KEY;
  const prevShared = process.env.GEMINI_API_KEY;
  const prevBackup = process.env.GEMINI_BACKUP_API_KEY;
  const prevFallback = process.env.GEMINI_FALLBACK_API_KEY;
  const prevSecondary = process.env.GEMINI_SECONDARY_API_KEY;
  const prevKey2 = process.env.GEMINI_API_KEY_2;
  const prevGoogleGen = process.env.GOOGLE_GENERATIVE_AI_API_KEY;
  const prevGoogle = process.env.GOOGLE_API_KEY;
  delete process.env.GEMINI_GENERADORA_API_KEY;
  delete process.env.GEMINI_EDITORA_API_KEY;
  delete process.env.GEMINI_API_KEY;
  delete process.env.GEMINI_BACKUP_API_KEY;
  delete process.env.GEMINI_FALLBACK_API_KEY;
  delete process.env.GEMINI_SECONDARY_API_KEY;
  delete process.env.GEMINI_API_KEY_2;
  delete process.env.GOOGLE_GENERATIVE_AI_API_KEY;
  delete process.env.GOOGLE_API_KEY;
  const writes: unknown[] = [];
  const attempts: EditorialAttemptRecord[] = [];
  let httpCalls = 0;
  const sharedDeps: EditorialDraftDependencies = {
    sleeper: async () => undefined,
    recordAttempt: (record) => { attempts.push(record); },
    fetcher: async () => { httpCalls += 1; return new Response('unexpected', { status: 500 }); },
    persist: async (record) => { writes.push(record); return { id: 'must-not-save' }; },
  };
  try {
    const disabled = await handleEditorialDraftGeneration(request(), 'admin@example.test', { VERCEL_ENV: 'preview', EDITORIAL_GENERATION_ENABLED: 'false' }, sharedDeps);
    assert.equal(disabled.status, 404);
    const missingKeys = await handleEditorialDraftGeneration(request(), 'admin@example.test', { VERCEL_ENV: 'preview', EDITORIAL_GENERATION_ENABLED: 'true' }, sharedDeps);
    assert.equal(missingKeys.status, 503);
    assert.equal(httpCalls, 0);
    assert.equal(attempts.length, 0);
    assert.equal(writes.length, 0);
  } finally {
    if (prevGen === undefined) delete process.env.GEMINI_GENERADORA_API_KEY;
    else process.env.GEMINI_GENERADORA_API_KEY = prevGen;
    if (prevEd === undefined) delete process.env.GEMINI_EDITORA_API_KEY;
    else process.env.GEMINI_EDITORA_API_KEY = prevEd;
    if (prevShared === undefined) delete process.env.GEMINI_API_KEY;
    else process.env.GEMINI_API_KEY = prevShared;
    if (prevBackup === undefined) delete process.env.GEMINI_BACKUP_API_KEY;
    else process.env.GEMINI_BACKUP_API_KEY = prevBackup;
    if (prevFallback === undefined) delete process.env.GEMINI_FALLBACK_API_KEY;
    else process.env.GEMINI_FALLBACK_API_KEY = prevFallback;
    if (prevSecondary === undefined) delete process.env.GEMINI_SECONDARY_API_KEY;
    else process.env.GEMINI_SECONDARY_API_KEY = prevSecondary;
    if (prevKey2 === undefined) delete process.env.GEMINI_API_KEY_2;
    else process.env.GEMINI_API_KEY_2 = prevKey2;
    if (prevGoogleGen === undefined) delete process.env.GOOGLE_GENERATIVE_AI_API_KEY;
    else process.env.GOOGLE_GENERATIVE_AI_API_KEY = prevGoogleGen;
    if (prevGoogle === undefined) delete process.env.GOOGLE_API_KEY;
    else process.env.GOOGLE_API_KEY = prevGoogle;
  }
});

test('Gemini HTTP 429, 503, and persistence errors return actionable non-secret error codes without saving', async () => {
  const prevGen = process.env.GEMINI_GENERADORA_API_KEY;
  const prevEd = process.env.GEMINI_EDITORA_API_KEY;
  process.env.GEMINI_GENERADORA_API_KEY = 'synthetic-gen-key';
  process.env.GEMINI_EDITORA_API_KEY = 'synthetic-ed-key';
  try {
    const rateLimited = await handleEditorialDraftGeneration(
      request(),
      'admin@example.test',
      { VERCEL_ENV: 'production', EDITORIAL_GENERATION_ENABLED: 'true' },
      {
        sleeper: async () => undefined,
        fetcher: async () => new Response('quota exceeded', { status: 429, headers: { 'retry-after': '2' } }),
        persist: async () => ({ id: 'never' }),
      },
    );
    assert.equal(rateLimited.status, 429);
    const body429 = await rateLimited.json() as { error: string; detail: string };
    assert.equal(body429.error, 'gemini_rate_limited');
    assert.match(body429.detail, /429/);

    const overloaded = await handleEditorialDraftGeneration(
      request(),
      'admin@example.test',
      { VERCEL_ENV: 'production', EDITORIAL_GENERATION_ENABLED: 'true' },
      {
        sleeper: async () => undefined,
        fetcher: async () => new Response('overloaded', { status: 503 }),
        persist: async () => ({ id: 'never' }),
      },
    );
    assert.equal(overloaded.status, 503);
    const body503 = await overloaded.json() as { error: string; detail: string };
    assert.equal(body503.error, 'gemini_temporarily_unavailable');
    assert.match(body503.detail, /503/);
    assert.match(body503.detail, /gemini-3\.6-flash, gemini-3\.5-flash-lite/);

    const dbFail = await handleEditorialDraftGeneration(
      request(),
      'admin@example.test',
      { VERCEL_ENV: 'production', EDITORIAL_GENERATION_ENABLED: 'true' },
      {
        generate: deps().dependencies.generate,
        persist: async () => { throw new Error('editorial_draft_persistence_failed'); },
      },
    );
    assert.equal(dbFail.status, 503);
    const bodyDb = await dbFail.json() as { error: string; detail: string };
    assert.equal(bodyDb.error, 'editorial_persistence_failed');
  } finally {
    if (prevGen === undefined) delete process.env.GEMINI_GENERADORA_API_KEY;
    else process.env.GEMINI_GENERADORA_API_KEY = prevGen;
    if (prevEd === undefined) delete process.env.GEMINI_EDITORA_API_KEY;
    else process.env.GEMINI_EDITORA_API_KEY = prevEd;
  }
});
