import assert from 'node:assert/strict';
import test from 'node:test';
import type { WeeklyEditorialDraft } from '../src/lib/reglas';
import type { EditorialAttemptRecord } from '../src/lib/editorial-generation';
import { containsRssHeadlineOverlap, handleEditorialDraftGeneration, type EditorialDraftDependencies } from '../src/lib/editorial-draft-service';

const words = (count: number) => Array.from({ length: count }, () => 'evidencia').join(' ');
const input = {
  topic: 'Decisiones públicas y transparencia',
  radarSignals: [{ title: 'Titular sintético de RSS para detectar un tema', outlet: 'Medio sintético', url: 'https://news.example.test/item' }],
  primaryEvidence: [{ id: 'acta-1', outlet: 'Concejo deliberante', url: 'https://gob.example.test/acta', checkedAt: '2026-12-09T10:00:00Z', verifiedFacts: ['El acta oficial consigna una votación nominal y su resultado.'] }],
};
function draft(): WeeklyEditorialDraft {
  return {
    title: 'Lo que el acta deja comprobar', report_text: words(420), comparison_text: words(90), changes: [],
    data_sources: [{ id: 'acta-1', outlet: 'Concejo deliberante', source_url: 'https://gob.example.test/acta' }],
    figures: [], cited_headlines: [], quotes: [], outlet_contributions: [], accusations: [],
  };
}
function request(body: unknown = input) {
  return new Request('https://preview.example.test/api/admin/editorial/generate', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body) });
}
function deps(output = draft()) {
  const writes: unknown[] = []; let generated = 0;
  const dependencies: EditorialDraftDependencies = {
    generate: async () => { generated += 1; return { state: 'pending', publication: 'disabled', persistence: 'none', draft: output, validation: { valid: true, report_word_count: 420, comparison_word_count: 90, issues: [] } }; },
    persist: async (record) => { writes.push(record); return { id: 'fixture-id' }; },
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
  const prodBody = await prodRes.json() as { state: string; publication: string };
  assert.equal(prodBody.state, 'pending');
  assert.equal(prodBody.publication, 'disabled');
  assert.equal(fixture.generated(), 1);
  assert.equal(fixture.writes.length, 1);
});

test('valid fixture is stored only as pending with primary-source evidence and publication disabled', async () => {
  const fixture = deps();
  const response = await handleEditorialDraftGeneration(request(), 'admin@example.test', { VERCEL_ENV: 'preview', EDITORIAL_GENERATION_ENABLED: 'true' }, fixture.dependencies);
  assert.equal(response.status, 201);
  assert.deepEqual(await response.json(), { id: 'fixture-id', title: 'Lo que el acta deja comprobar', state: 'pending', review_required: true, publication: 'disabled', persistence: 'supabase', rss_bodies_used: false });
  assert.equal(fixture.writes.length, 1);
  const persisted = fixture.writes[0] as { estado: string; analisis: string };
  assert.equal(persisted.estado, 'pending');
  assert.match(persisted.analisis, /verified_primary_evidence/);
  assert.match(persisted.analisis, /gob\.example\.test\/acta/);
  assert.doesNotMatch(persisted.analisis, /Titular sintético de RSS/);
});

test('headline overlap in generated text is rejected without persistence', async () => {
  const copied = draft(); copied.report_text = `Titular sintético de RSS para detectar un tema ${words(420)}`;
  const fixture = deps(copied);
  assert.equal(containsRssHeadlineOverlap(copied, input.radarSignals), true);
  const response = await handleEditorialDraftGeneration(request(), 'admin@example.test', { VERCEL_ENV: 'preview', EDITORIAL_GENERATION_ENABLED: 'true' }, fixture.dependencies);
  assert.equal(response.status, 422);
  assert.equal(fixture.writes.length, 0);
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
  assert.deepEqual(await response.json(), { error: 'request_too_large' });
  assert.equal(fixture.generated(), 0);
  assert.equal(fixture.writes.length, 0);
});

test('exhausted editorial HTTP budget fails closed without persisting a partial pending draft', async () => {
  const prevGen = process.env.GEMINI_GENERADORA_API_KEY;
  const prevEd = process.env.GEMINI_EDITORA_API_KEY;
  process.env.GEMINI_GENERADORA_API_KEY = 'synthetic-gen-key';
  process.env.GEMINI_EDITORA_API_KEY = 'synthetic-ed-key';
  const writes: unknown[] = [];
  const attempts: EditorialAttemptRecord[] = [];
  let httpCalls = 0;
  try {
    const response = await handleEditorialDraftGeneration(
      request(),
      'admin@example.test',
      { VERCEL_ENV: 'preview', EDITORIAL_GENERATION_ENABLED: 'true' },
      {
        sleeper: async () => undefined,
        recordAttempt: (record) => { attempts.push(record); },
        fetcher: async () => {
          httpCalls += 1;
          if (httpCalls === 1) return Response.json({ candidates: [{ content: { parts: [{ text: JSON.stringify(draft()) }] } }] });
          return new Response('temporary', { status: 503 });
        },
        persist: async (record) => { writes.push(record); return { id: 'must-not-save' }; },
      },
    );
    assert.equal(response.status, 503);
    assert.deepEqual(await response.json(), { error: 'editorial_draft_generation_unavailable' });
    assert.equal(httpCalls, 3);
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
  delete process.env.GEMINI_GENERADORA_API_KEY;
  delete process.env.GEMINI_EDITORA_API_KEY;
  delete process.env.GEMINI_API_KEY;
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
  }
});
