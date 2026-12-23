import assert from 'node:assert/strict';
import test from 'node:test';
import { CLICKBAIT_CRITERIA, ClickbaitAnalysisSchema, ClickbaitHeadlineSchema, overallClickbaitScore } from '../schemas/clickbait';
import { CLICKBAIT_BATCH_SIZE, handleClickbaitJob, type ClickbaitJobRepository, type ClickbaitScoreRow } from '../src/lib/clickbait-job';
import { callGemini, createClickbaitAnalyzer, GeminiQuotaError, getGeminiKeySlotCount, parseGeminiAnalysis, resolveGeminiKeyPool, type UsageLedger } from '../src/lib/gemini';

const SECRET = 'synthetic-cron-secret-32-chars-or-more';
const HEADLINE_ID = 'cbf8b6e7-6c9d-40f1-b512-1ccf76987c80';
const MEDIUM_ID = '4b61f736-5747-42de-91e1-f5ad31d82e4b';
const fixtureAnalysis = {
  criterios: CLICKBAIT_CRITERIA.map((criterio, index) => ({ criterio, puntaje: index * 20, fundamento: `Señal sintética ${index}; fragmento exacto breve.` })),
};
const fixtureHeadline = { id: HEADLINE_ID, title: 'Titular ficticio de prueba', sourceUrl: 'https://example.test/ficticio', titleHash: 'a'.repeat(64), mediumId: MEDIUM_ID };
function makeLedger(seed = 0) {
  let count = seed;
  const records: Array<{ service: string; route: string; calls: number }> = [];
  const ledger: UsageLedger = {
    async countToday() { return count; },
    async record(service, route, calls) { count += calls; records.push({ service, route, calls }); },
  };
  return { ledger, records, count: () => count };
}
function makeRepository(headlines: unknown[], hashes: Set<string> = new Set()) {
  const usage = makeLedger();
  const scores: ClickbaitScoreRow[][] = [];
  let reads = 0;
  const repository: ClickbaitJobRepository = {
    ...usage.ledger,
    async fetchUnscored(limit) { reads += 1; assert.equal(limit, 200); return headlines; },
    async fetchScoredHashes() { reads += 1; return hashes; },
    async storeScores(rows) { scores.push(rows); },
  };
  return { repository, scores, reads: () => reads, usage };
}
function request(secret = SECRET) {
  return new Request('https://site.example.test/api/jobs/clickbait', { method: 'POST', headers: { authorization: `Bearer ${secret}` } });
}

test('strict schema accepts exactly five integer signals in range and computes mean', () => {
  const parsed = ClickbaitAnalysisSchema.parse(fixtureAnalysis);
  assert.equal(parsed.criterios.length, 5);
  assert.equal(overallClickbaitScore(parsed), 40);
  assert.equal(ClickbaitAnalysisSchema.safeParse({ ...fixtureAnalysis, total: 55 }).success, false);
  assert.equal(ClickbaitAnalysisSchema.safeParse({ criterios: [...fixtureAnalysis.criterios, fixtureAnalysis.criterios[0]] }).success, false);
  assert.equal(ClickbaitAnalysisSchema.safeParse({ criterios: fixtureAnalysis.criterios.map((c, i) => i ? c : { ...c, puntaje: 101 }) }).success, false);
  const longQuote = '“' + `${'word '.repeat(15)}word` + '”';
  assert.equal(ClickbaitAnalysisSchema.safeParse({ criterios: fixtureAnalysis.criterios.map((c, i) => i ? c : { ...c, fundamento: longQuote }) }).success, false);
});

test('headline validation requires the exact bounded title, HTTPS source and hash', () => {
  assert.equal(ClickbaitHeadlineSchema.safeParse(fixtureHeadline).success, true);
  assert.equal(ClickbaitHeadlineSchema.safeParse({ ...fixtureHeadline, sourceUrl: 'http://example.test/' }).success, false);
  assert.equal(ClickbaitHeadlineSchema.safeParse({ ...fixtureHeadline, titleHash: 'not-a-hash' }).success, false);
});

test('Gemini analysis parses strict JSON and rejects malformed/out-of-range model output', () => {
  assert.deepEqual(parseGeminiAnalysis(JSON.stringify(fixtureAnalysis)), fixtureAnalysis);
  assert.throws(() => parseGeminiAnalysis('not-json'));
  assert.throws(() => parseGeminiAnalysis(JSON.stringify({ criterios: [{ ...fixtureAnalysis.criterios[0], puntaje: -1 }] })));
});


test('Gemini transport retries transient errors with exponential backoff using only a synthetic key', async () => {
  const oldGenerator = process.env.GEMINI_GENERADORA_API_KEY;
  process.env.GEMINI_GENERADORA_API_KEY = 'synthetic-test-key-never-sent-to-google';
  const delays: number[] = [];
  let requests = 0;
  try {
    const text = await callGemini('synthetic prompt only', 'GENERADORA', async (_input, init) => {
      requests += 1;
      assert.equal(new Headers(init?.headers).get('x-goog-api-key'), 'synthetic-test-key-never-sent-to-google');
      if (requests === 1) return new Response('temporary', { status: 503 });
      return Response.json({ candidates: [{ content: { parts: [{ text: JSON.stringify(fixtureAnalysis) }] } }] });
    }, async (ms) => { delays.push(ms); });
    assert.equal(JSON.parse(text).criterios.length, 5);
    assert.equal(requests, 2);
    assert.deepEqual(delays, [350]);

    // Regression: default shared transport keeps its 4-attempt retry budget (not the 2-per-pass editorial cap).
    const regressionDelays: number[] = [];
    let regressionRequests = 0;
    const recovered = await callGemini('synthetic prompt only', 'GENERADORA', async () => {
      regressionRequests += 1;
      if (regressionRequests < 4) return new Response('temporary', { status: 503 });
      return Response.json({ candidates: [{ content: { parts: [{ text: JSON.stringify(fixtureAnalysis) }] } }] });
    }, async (ms) => { regressionDelays.push(ms); });
    assert.equal(JSON.parse(recovered).criterios.length, 5);
    assert.equal(regressionRequests, 4);
    assert.deepEqual(regressionDelays, [350, 700, 1400]);
  } finally {
    if (oldGenerator === undefined) delete process.env.GEMINI_GENERADORA_API_KEY;
    else process.env.GEMINI_GENERADORA_API_KEY = oldGenerator;
  }
});

test('daily quota stops before Gemini calls when two-role analysis would exceed the quota', async () => {
  const { ledger } = makeLedger(249);
  let calls = 0;
  const analyzer = createClickbaitAnalyzer({ ledger, dailyQuota: 250, generator: async () => { calls += 1; return JSON.stringify(fixtureAnalysis); } });
  await assert.rejects(() => analyzer.analyze({ title: 'Titular sintético', sourceUrl: 'https://example.test/' }), GeminiQuotaError);
  assert.equal(calls, 0);
});

test('two distinct roles are invoked and use ledger accounting with synthetic transport only', async () => {
  const { ledger, records } = makeLedger();
  const roles: string[] = [];
  const analyzer = createClickbaitAnalyzer({ ledger, dailyQuota: 3, generator: async (_prompt, role) => { roles.push(role); return JSON.stringify(fixtureAnalysis); } });
  const result = await analyzer.analyze({ title: 'Titular exacto ficticio', sourceUrl: 'https://example.test/h' });
  assert.equal(result.criterios.length, 5);
  assert.deepEqual(roles, ['GENERADORA', 'EDITORA']);
  assert.deepEqual(records, [
    { service: 'gemini', route: '/api/jobs/clickbait', calls: 1 },
    { service: 'gemini', route: '/api/jobs/clickbait', calls: 1 },
  ]);
});

test('clickbait analyzer records every initiated HTTP attempt including transient retries', async () => {
  const prevGen = process.env.GEMINI_GENERADORA_API_KEY;
  const prevEd = process.env.GEMINI_EDITORA_API_KEY;
  process.env.GEMINI_GENERADORA_API_KEY = 'synthetic-gen-key';
  process.env.GEMINI_EDITORA_API_KEY = 'synthetic-ed-key';
  const { ledger, records } = makeLedger();
  let httpCalls = 0;
  try {
    const analyzer = createClickbaitAnalyzer({
      ledger,
      dailyQuota: 10,
      sleeper: async () => undefined,
      fetcher: async () => {
        httpCalls += 1;
        if (httpCalls === 1) return new Response('temporary', { status: 503 });
        return Response.json({ candidates: [{ content: { parts: [{ text: JSON.stringify(fixtureAnalysis) }] } }] });
      },
    });
    const result = await analyzer.analyze({ title: 'Titular exacto ficticio', sourceUrl: 'https://example.test/h' });
    assert.equal(result.criterios.length, 5);
    assert.equal(httpCalls, 3);
    assert.equal(records.length, 3);
  } finally {
    if (prevGen === undefined) delete process.env.GEMINI_GENERADORA_API_KEY;
    else process.env.GEMINI_GENERADORA_API_KEY = prevGen;
    if (prevEd === undefined) delete process.env.GEMINI_EDITORA_API_KEY;
    else process.env.GEMINI_EDITORA_API_KEY = prevEd;
  }
});

test('job authenticates and checks disabled gate before creating database dependencies', async () => {
  let created = 0;
  const deps = { cronSecret: SECRET, enabled: false, createRepository: () => { created += 1; throw new Error('must not construct'); }, createAnalyzer: () => { throw new Error('unused'); } };
  assert.equal((await handleClickbaitJob(request('wrong'), deps)).status, 401);
  assert.equal((await handleClickbaitJob(request(), deps)).status, 503);
  assert.equal(created, 0);
});

test('job processes at most 25 unique title hashes and persists only five validated criteria', async () => {
  const rows = Array.from({ length: 30 }, (_, index) => ({ ...fixtureHeadline, id: `00000000-0000-4000-8000-${String(index + 1).padStart(12, '0')}`, title: `Synthetic title ${index}`, titleHash: index === 1 ? '0'.repeat(64) : `${String(index + 1).padStart(64, '0')}` }));
  const store = makeRepository(rows, new Set(['0'.repeat(64)]));
  let analyzed = 0;
  const response = await handleClickbaitJob(request(), {
    cronSecret: SECRET,
    enabled: true,
    createRepository: () => store.repository,
    createAnalyzer: () => ({ async analyze({ title }) { assert.match(title, /^Synthetic title/); analyzed += 1; return ClickbaitAnalysisSchema.parse(fixtureAnalysis); } }),
  });
  const body = await response.json() as { processed: number; batch_size: number };
  assert.equal(response.status, 200);
  assert.equal(body.processed, CLICKBAIT_BATCH_SIZE);
  assert.equal(body.batch_size, 25);
  assert.equal(analyzed, 25);
  assert.equal(store.scores.length, 25);
  assert.equal(store.scores.every((batch) => batch.length === 5), true);
});

test('job projection supplies only exact title and source URL; unknown body fields are rejected', async () => {
  const store = makeRepository([fixtureHeadline]);
  let sawTitle = '';
  const response = await handleClickbaitJob(request(), {
    cronSecret: SECRET, enabled: true, createRepository: () => store.repository,
    createAnalyzer: () => ({ async analyze({ title }) { sawTitle = title; return ClickbaitAnalysisSchema.parse(fixtureAnalysis); } }),
  });
  const resultText = await response.text();
  assert.equal(response.status, 200);
  assert.equal(sawTitle, fixtureHeadline.title);
  assert.equal(resultText.includes(fixtureHeadline.title), false);
  assert.equal(ClickbaitHeadlineSchema.safeParse({ ...fixtureHeadline, articleBody: 'Never allowed' }).success, false);
});

test('callGemini rotates through active default and fallback models on 503 and 404', async () => {
  const oldGenerator = process.env.GEMINI_GENERADORA_API_KEY;
  process.env.GEMINI_GENERADORA_API_KEY = 'synthetic-test-key-never-sent-to-google';
  const urls: string[] = [];
  const delays: number[] = [];
  try {
    const out = await callGemini('synthetic fallback prompt', 'GENERADORA', async (input) => {
      urls.push(String(input));
      if (urls.length === 1) return new Response('not found', { status: 404 });
      if (urls.length === 2) return new Response('overloaded', { status: 503 });
      return Response.json({ candidates: [{ content: { parts: [{ text: JSON.stringify(fixtureAnalysis) }] } }] });
    }, async (ms) => {
      delays.push(ms);
    });
    assert.equal(JSON.parse(out).criterios.length, 5);
    assert.deepEqual(urls, [
      'https://generativelanguage.googleapis.com/v1beta/models/gemini-2.5-flash:generateContent',
      'https://generativelanguage.googleapis.com/v1beta/models/gemini-3.5-flash-lite:generateContent',
      'https://generativelanguage.googleapis.com/v1beta/models/gemini-3.6-flash:generateContent',
    ]);
    // 404 advances immediately (0 delay recorded), 503 sleeps 700ms (attempt index 1 -> 350 * 2).
    assert.deepEqual(delays, [700]);
  } finally {
    if (oldGenerator === undefined) delete process.env.GEMINI_GENERADORA_API_KEY;
    else process.env.GEMINI_GENERADORA_API_KEY = oldGenerator;
  }
});

test('callGemini rotates to distinct backup API key on 503/429 and sets model-appropriate thinkingConfig', async () => {
  const prevGen = process.env.GEMINI_GENERADORA_API_KEY;
  const prevBackup = process.env.GEMINI_BACKUP_API_KEY;
  process.env.GEMINI_GENERADORA_API_KEY = 'primary-key-test';
  process.env.GEMINI_BACKUP_API_KEY = 'backup-key-test';
  const usedKeys: string[] = [];
  const usedModels: string[] = [];
  const seenThinkingConfig: Array<unknown> = [];
  try {
    const out = await callGemini(
      'synthetic backup key prompt',
      'GENERADORA',
      async (input, init) => {
        const url = String(input);
        const match = /models\/([^:]+):generateContent/.exec(url);
        usedModels.push(match?.[1] ?? '');
        usedKeys.push(new Headers(init?.headers).get('x-goog-api-key') ?? '');
        const parsedBody = JSON.parse(String(init?.body ?? '{}')) as {
          generationConfig?: { thinkingConfig?: unknown };
        };
        seenThinkingConfig.push(parsedBody.generationConfig?.thinkingConfig ?? null);
        if (usedKeys.length === 1) {
          return new Response('model overloaded', { status: 503 });
        }
        return Response.json({ candidates: [{ content: { parts: [{ text: JSON.stringify(fixtureAnalysis) }] } }] });
      },
      async () => undefined,
    );
    assert.equal(JSON.parse(out).criterios.length, 5);
    assert.deepEqual(usedKeys, ['primary-key-test', 'backup-key-test']);
    assert.deepEqual(usedModels, ['gemini-2.5-flash', 'gemini-3.5-flash-lite']);
    assert.deepEqual(seenThinkingConfig, [{ thinkingBudget: 512 }, null]);

    const flash3ThinkingSeen: Array<unknown> = [];
    await callGemini(
      'synthetic 3.6 flash prompt',
      'GENERADORA',
      async (_input, init) => {
        const parsedBody = JSON.parse(String(init?.body ?? '{}')) as {
          generationConfig?: { thinkingConfig?: unknown };
        };
        flash3ThinkingSeen.push(parsedBody.generationConfig?.thinkingConfig ?? null);
        return Response.json({ candidates: [{ content: { parts: [{ text: JSON.stringify(fixtureAnalysis) }] } }] });
      },
      async () => undefined,
      { models: ['gemini-3.6-flash'] },
    );
    assert.deepEqual(flash3ThinkingSeen, [{ thinkingLevel: 'low' }]);
  } finally {
    if (prevGen === undefined) delete process.env.GEMINI_GENERADORA_API_KEY;
    else process.env.GEMINI_GENERADORA_API_KEY = prevGen;
    if (prevBackup === undefined) delete process.env.GEMINI_BACKUP_API_KEY;
    else process.env.GEMINI_BACKUP_API_KEY = prevBackup;
  }
});

test('callGemini dynamically discovers live generateContent models from GET /v1beta/models on 404 or 503', async () => {
  const oldGenerator = process.env.GEMINI_GENERADORA_API_KEY;
  process.env.GEMINI_GENERADORA_API_KEY = 'synthetic-discovery-unique-key-123';
  const calls: string[] = [];
  try {
    const out = await callGemini(
      'synthetic discovery prompt',
      'GENERADORA',
      async (input, init) => {
        const url = String(input);
        calls.push(`${init?.method ?? 'GET'} ${url}`);
        if (url.includes('/v1beta/models?pageSize=')) {
          return Response.json({
            models: [
              { name: 'models/embedding-001', supportedGenerationMethods: ['embedContent'] },
              { name: 'models/gemini-live-test', supportedGenerationMethods: ['generateContent'] },
              { name: 'models/gemini-3.5-flash-synth', supportedGenerationMethods: ['generateContent'] },
            ],
          });
        }
        if (calls.length === 1) return new Response('missing model', { status: 404 });
        return Response.json({ candidates: [{ content: { parts: [{ text: JSON.stringify(fixtureAnalysis) }] } }] });
      },
      async () => undefined,
      { enableModelDiscovery: true },
    );
    assert.equal(JSON.parse(out).criterios.length, 5);
    assert.deepEqual(calls, [
      'POST https://generativelanguage.googleapis.com/v1beta/models/gemini-2.5-flash:generateContent',
      'GET https://generativelanguage.googleapis.com/v1beta/models?pageSize=100',
      'POST https://generativelanguage.googleapis.com/v1beta/models/gemini-3.5-flash-synth:generateContent',
    ]);
  } finally {
    if (oldGenerator === undefined) delete process.env.GEMINI_GENERADORA_API_KEY;
    else process.env.GEMINI_GENERADORA_API_KEY = oldGenerator;
  }
});

test('callGemini deprioritizes recently-503 models when useCooldowns is active and skips cyber/latest aliases ahead of active models', async () => {
  const prevGen = process.env.GEMINI_GENERADORA_API_KEY;
  process.env.GEMINI_GENERADORA_API_KEY = 'synthetic-cooldown-key-456';
  const calls: string[] = [];
  try {
    await callGemini(
      'first cooldown run',
      'GENERADORA',
      async (input) => {
        const url = String(input);
        calls.push(url);
        if (url.includes('/v1beta/models?pageSize=')) {
          return Response.json({
            models: [
              { name: 'models/gemini-3.8-flash-cyber', supportedGenerationMethods: ['generateContent'] },
              { name: 'models/gemini-flash-latest', supportedGenerationMethods: ['generateContent'] },
              { name: 'models/gemini-3.8-flash', supportedGenerationMethods: ['generateContent'] },
              { name: 'models/gemini-3.5-flash-lite', supportedGenerationMethods: ['generateContent'] },
            ],
          });
        }
        if (calls.filter((u) => u.includes(':generateContent')).length === 1) {
          return new Response('overloaded', { status: 503 });
        }
        return Response.json({ candidates: [{ content: { parts: [{ text: JSON.stringify(fixtureAnalysis) }] } }] });
      },
      async () => undefined,
      { enableModelDiscovery: true, useCooldowns: true },
    );
    assert.match(calls[0]!, /gemini-2\.5-flash:generateContent/);
    assert.match(calls[2]!, /gemini-3\.8-flash:generateContent/);
    assert.equal(calls.some((u) => u.includes('cyber') || u.includes('flash-latest')), false);

    const secondCalls: string[] = [];
    await callGemini(
      'second cooldown run',
      'GENERADORA',
      async (input) => {
        secondCalls.push(String(input));
        return Response.json({ candidates: [{ content: { parts: [{ text: JSON.stringify(fixtureAnalysis) }] } }] });
      },
      async () => undefined,
      { models: ['gemini-2.5-flash', 'gemini-3.8-flash'], useCooldowns: true },
    );
    assert.match(secondCalls[0]!, /gemini-3\.8-flash:generateContent/);
  } finally {
    if (prevGen === undefined) delete process.env.GEMINI_GENERADORA_API_KEY;
    else process.env.GEMINI_GENERADORA_API_KEY = prevGen;
  }
});

test('resolveGeminiKeyPool loads 5+ numbered backup keys and keySlot pins each key independently', async () => {
  const keysToClear = [
    'GEMINI_GENERADORA_API_KEY',
    'GEMINI_BACKUP_API_KEY_1',
    'GEMINI_BACKUP_API_KEY_2',
    'GEMINI_BACKUP_API_KEY_3',
    'GEMINI_BACKUP_API_KEY_4',
    'GEMINI_BACKUP_API_KEY_5',
  ] as const;
  const prev: Record<string, string | undefined> = {};
  for (const k of keysToClear) prev[k] = process.env[k];
  process.env.GEMINI_GENERADORA_API_KEY = 'slot-0-key';
  process.env.GEMINI_BACKUP_API_KEY_1 = 'slot-1-key';
  process.env.GEMINI_BACKUP_API_KEY_2 = 'slot-2-key';
  process.env.GEMINI_BACKUP_API_KEY_3 = 'slot-3-key';
  process.env.GEMINI_BACKUP_API_KEY_4 = 'slot-4-key';
  process.env.GEMINI_BACKUP_API_KEY_5 = 'slot-5-key';
  try {
    const pool = resolveGeminiKeyPool('GENERADORA');
    assert.equal(getGeminiKeySlotCount('GENERADORA'), 6);
    assert.deepEqual(pool.slice(0, 6), ['slot-0-key', 'slot-1-key', 'slot-2-key', 'slot-3-key', 'slot-4-key', 'slot-5-key']);

    let sentKey = '';
    await callGemini(
      'pinned slot prompt',
      'GENERADORA',
      async (_input, init) => {
        sentKey = new Headers(init?.headers).get('x-goog-api-key') ?? '';
        return Response.json({ candidates: [{ content: { parts: [{ text: JSON.stringify(fixtureAnalysis) }] } }] });
      },
      async () => undefined,
      { keySlot: 4, model: 'gemini-2.5-flash', maxAttempts: 1 },
    );
    assert.equal(sentKey, 'slot-4-key');
  } finally {
    for (const k of keysToClear) {
      if (prev[k] === undefined) delete process.env[k];
      else process.env[k] = prev[k];
    }
  }
});
