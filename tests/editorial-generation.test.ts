import assert from 'node:assert/strict';
import test from 'node:test';
import type { WeeklyEditorialDraft } from '../src/lib/reglas';
import {
  buildEditorialPassPrompt,
  buildGenerationPrompt,
  createEditorialGeminiGenerator,
  createEditorialRequestBudget,
  EDITORIAL_MAX_ATTEMPTS_PER_PASS,
  EDITORIAL_MAX_HTTP_ATTEMPTS,
  EditorialGenerationError,
  EditorialRequestBudgetError,
  generateEditorialDraft,
  validateEditorialGenerationInput,
  type EditorialAttemptRecord,
} from '../src/lib/editorial-generation';
import { GeminiConfigurationError } from '../src/lib/gemini';

const input = {
  topic: 'Transparencia en decisiones públicas',
  radarSignals: [{ title: 'Metadato de RSS que no debe replicarse', outlet: 'Medio de prueba', url: 'https://news.example.test/item', publishedAt: '2026-12-09T10:00:00Z', body: 'cuerpo que nunca debe llegar al modelo' }],
  primaryEvidence: [{ id: 'acta-1', outlet: 'Boletín oficial', url: 'https://gob.example.test/acta', checkedAt: '2026-12-09T10:10:00Z', verifiedFacts: ['El acta registra una votación nominal y consigna el resultado oficial.'] }],
};
const words = (count: number) => Array.from({ length: count }, () => 'palabra').join(' ');
function draft(): WeeklyEditorialDraft {
  return {
    title: 'Qué permite verificar el acta y qué queda pendiente',
    report_text: words(420), comparison_text: words(90), changes: [],
    data_sources: [{ id: 'acta-1', outlet: 'Boletín oficial', source_url: 'https://gob.example.test/acta' }],
    figures: [], cited_headlines: [], quotes: [], outlet_contributions: [], accusations: [],
  };
}

test('generation input strips RSS to minimal metadata and rejects missing primary evidence', () => {
  const clean = validateEditorialGenerationInput(input);
  assert.deepEqual(clean.radarSignals[0], { title: 'Metadato de RSS que no debe replicarse', outlet: 'Medio de prueba', url: 'https://news.example.test/item', publishedAt: '2026-12-09T10:00:00Z' });
  assert.doesNotMatch(JSON.stringify(clean), /cuerpo que nunca/);
  assert.throws(() => validateEditorialGenerationInput({ ...input, primaryEvidence: [] }), (error) => error instanceof EditorialGenerationError && error.message === 'primary_evidence_required');
  assert.throws(() => validateEditorialGenerationInput({ ...input, primaryEvidence: [{ ...input.primaryEvidence[0], checkedAt: '2099-01-01T00:00:00.000Z' }] }), (error) => error instanceof EditorialGenerationError && error.message === 'invalid_primary_evidence');
  assert.throws(() => validateEditorialGenerationInput({ ...input, radarSignals: [{ ...input.radarSignals[0], url: 'http://news.example.test/item' }] }), /invalid_radar_metadata/);
});

test('generation and distinct editing passes remain pending, non-persistent and never publish', async () => {
  const roles: string[] = [];
  const prompts: string[] = [];
  const result = await generateEditorialDraft(input, async (prompt, role) => {
    roles.push(role); prompts.push(prompt); return JSON.stringify(draft());
  });
  assert.deepEqual(roles, ['GENERADORA', 'EDITORA']);
  assert.match(prompts[0], /fuentes primarias verificadas/);
  assert.match(prompts[1], /TAREA EDITORA/);
  assert.doesNotMatch(prompts[0], /cuerpo que nunca/);
  assert.doesNotMatch(prompts[1], /cuerpo que nunca/);
  assert.equal(result.state, 'pending');
  assert.equal(result.persistence, 'none');
  assert.equal(result.publication, 'disabled');
  assert.equal(result.validation.valid, true);
});

test('generation prompt forbids RSS paraphrase and editor prompt cannot introduce evidence', () => {
  assert.match(buildGenerationPrompt(input), /Nunca las uses como prueba/);
  assert.match(buildEditorialPassPrompt(draft(), []), /No agregues evidencia, hechos, cifras, citas o URLs/);
});

test('unsafe or malformed model output fails closed before a draft can leave the generator', async () => {
  await assert.rejects(() => generateEditorialDraft(input, async () => '{bad json'), /invalid_model_json/);
  const unsafe = draft(); unsafe.data_sources.push({ id: 'rss', outlet: 'Medio de prueba', source_url: 'https://news.example.test/item' });
  await assert.rejects(() => generateEditorialDraft(input, async () => JSON.stringify(unsafe)), /model_added_unverified_source/);
});


test('generator rejects RSS headlines and direct quotations instead of reproducing publisher material', async () => {
  const withHeadline = draft();
  withHeadline.cited_headlines = [{ headline: 'Titular de una fuente editorial', source_url: 'https://gob.example.test/acta', data_source_id: 'acta-1' }];
  await assert.rejects(
    () => generateEditorialDraft(input, async () => JSON.stringify(withHeadline)),
    (error) => error instanceof EditorialGenerationError && error.message === 'model_added_unverified_editorial_material',
  );

  const withQuote = draft();
  withQuote.quotes = [{ text: 'Cita textual de una fuente', source_url: 'https://gob.example.test/acta', data_source_id: 'acta-1' }];
  await assert.rejects(
    () => generateEditorialDraft(input, async () => JSON.stringify(withQuote)),
    (error) => error instanceof EditorialGenerationError && error.message === 'model_added_unverified_editorial_material',
  );
});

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

function geminiOkResponse(payload: unknown): Response {
  return Response.json({ candidates: [{ content: { parts: [{ text: JSON.stringify(payload) }] } }] });
}

test('editorial generation enforces a shared cap of 4 HTTP attempts total and 2 per pass while recording every attempt', async () => {
  await withSyntheticGeminiKeys({ generadora: 'synthetic-gen-key', editora: 'synthetic-ed-key' }, async () => {
    const attempts: EditorialAttemptRecord[] = [];
    const seenKeys: string[] = [];
    const delays: number[] = [];
    let httpCalls = 0;

    const result = await generateEditorialDraft(input, {
      recordAttempt: (record) => { attempts.push(record); },
      sleeper: async (ms) => { delays.push(ms); },
      fetcher: async (_url, init) => {
        httpCalls += 1;
        seenKeys.push(new Headers(init?.headers).get('x-goog-api-key') ?? '');
        if (httpCalls === 1) return new Response('temporary', { status: 503 });
        if (httpCalls === 2) return geminiOkResponse(draft());
        if (httpCalls === 3) return new Response('rate limit', { status: 429 });
        return geminiOkResponse(draft());
      },
    });

    assert.equal(result.state, 'pending');
    assert.equal(httpCalls, EDITORIAL_MAX_HTTP_ATTEMPTS);
    assert.deepEqual(seenKeys, ['synthetic-gen-key', 'synthetic-gen-key', 'synthetic-ed-key', 'synthetic-ed-key']);
    assert.deepEqual(delays, [350, 350]);
    assert.deepEqual(attempts, [
      { role: 'GENERADORA', totalAttempt: 1, passAttempt: 1 },
      { role: 'GENERADORA', totalAttempt: 2, passAttempt: 2 },
      { role: 'EDITORA', totalAttempt: 3, passAttempt: 1 },
      { role: 'EDITORA', totalAttempt: 4, passAttempt: 2 },
    ]);
  });
});

test('first pass retries at most once on transient errors and never starts the second pass when it fails', async () => {
  await withSyntheticGeminiKeys({ generadora: 'synthetic-gen-key', editora: 'synthetic-ed-key' }, async () => {
    const attempts: EditorialAttemptRecord[] = [];
    const seenKeys: string[] = [];
    let httpCalls = 0;

    await assert.rejects(() => generateEditorialDraft(input, {
      recordAttempt: (record) => { attempts.push(record); },
      sleeper: async () => undefined,
      fetcher: async (_url, init) => {
        httpCalls += 1;
        seenKeys.push(new Headers(init?.headers).get('x-goog-api-key') ?? '');
        throw new TypeError('simulated network failure');
      },
    }), /simulated network failure/);

    assert.equal(httpCalls, EDITORIAL_MAX_ATTEMPTS_PER_PASS);
    assert.deepEqual(seenKeys, ['synthetic-gen-key', 'synthetic-gen-key']);
    assert.equal(attempts.length, httpCalls);
    assert.deepEqual(attempts.map((a) => a.role), ['GENERADORA', 'GENERADORA']);
  });
});

test('second pass stops at 2 attempts and shared operation budget never exceeds 4 HTTP requests', async () => {
  await withSyntheticGeminiKeys({ generadora: 'synthetic-gen-key', editora: 'synthetic-ed-key' }, async () => {
    const attempts: EditorialAttemptRecord[] = [];
    let httpCalls = 0;

    await assert.rejects(() => generateEditorialDraft(input, {
      recordAttempt: (record) => { attempts.push(record); },
      sleeper: async () => undefined,
      fetcher: async () => {
        httpCalls += 1;
        if (httpCalls === 1) return new Response('temporary', { status: 503 });
        if (httpCalls === 2) return geminiOkResponse(draft());
        return new Response('still failing', { status: 503 });
      },
    }), /HTTP 503/);

    assert.equal(httpCalls, 4);
    assert.equal(attempts.length, 4);

    // Budget is shared across passes and cannot be reset or exceeded even if reused directly.
    const budget = createEditorialRequestBudget(99, 99);
    assert.equal(budget.maxTotal, 4);
    assert.equal(budget.maxPerPass, 2);
    let extraCalls = 0;
    const bounded = createEditorialGeminiGenerator({
      budget,
      sleeper: async () => undefined,
      fetcher: async () => { extraCalls += 1; return geminiOkResponse(draft()); },
    });
    await bounded('p1', 'GENERADORA');
    await bounded('p2', 'GENERADORA');
    await assert.rejects(() => bounded('p3', 'GENERADORA'), EditorialRequestBudgetError);
    await bounded('p4', 'EDITORA');
    await bounded('p5', 'EDITORA');
    await assert.rejects(() => bounded('p6', 'EDITORA'), EditorialRequestBudgetError);
    assert.equal(extraCalls, 4);
    assert.equal(budget.totalAttempts(), 4);
  });
});

test('permanent HTTP and malformed model responses never trigger retries or a second pass', async () => {
  await withSyntheticGeminiKeys({ generadora: 'synthetic-gen-key', editora: 'synthetic-ed-key' }, async () => {
    for (const status of [400, 401, 403]) {
      let httpCalls = 0;
      const attempts: EditorialAttemptRecord[] = [];
      await assert.rejects(() => generateEditorialDraft(input, {
        recordAttempt: (record) => { attempts.push(record); },
        sleeper: async () => { throw new Error('must not sleep on permanent error'); },
        fetcher: async () => { httpCalls += 1; return new Response('permanent', { status }); },
      }), new RegExp(`HTTP ${status}`));
      assert.equal(httpCalls, 1);
      assert.equal(attempts.length, 1);
    }

    let emptyCalls = 0;
    await assert.rejects(() => generateEditorialDraft(input, {
      sleeper: async () => { throw new Error('must not sleep on malformed 200'); },
      fetcher: async () => { emptyCalls += 1; return Response.json({ candidates: [] }); },
    }), /empty text/i);
    assert.equal(emptyCalls, 1);
  });
});

test('EDITORA falls back to GEMINI_GENERADORA_API_KEY when no separate editor key is set, and missing keys fail closed', async () => {
  await withSyntheticGeminiKeys({ generadora: 'synthetic-shared-key', editora: undefined }, async () => {
    const seenKeys: string[] = [];
    const result = await generateEditorialDraft(input, {
      sleeper: async () => undefined,
      fetcher: async (_url, init) => {
        seenKeys.push(new Headers(init?.headers).get('x-goog-api-key') ?? '');
        return geminiOkResponse(draft());
      },
    });
    assert.equal(result.state, 'pending');
    assert.deepEqual(seenKeys, ['synthetic-shared-key', 'synthetic-shared-key']);
  });

  await withSyntheticGeminiKeys({ generadora: undefined, editora: undefined }, async () => {
    let httpCalls = 0;
    const attempts: EditorialAttemptRecord[] = [];
    await assert.rejects(() => generateEditorialDraft(input, {
      recordAttempt: (record) => { attempts.push(record); },
      fetcher: async () => { httpCalls += 1; return geminiOkResponse(draft()); },
    }), GeminiConfigurationError);
    assert.equal(httpCalls, 0);
    assert.equal(attempts.length, 0);
  });
});
