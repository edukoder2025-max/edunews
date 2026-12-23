import assert from 'node:assert/strict';
import test from 'node:test';
import type { WeeklyEditorialDraft } from '../src/lib/reglas';
import type { EditorialAttemptRecord } from '../src/lib/editorial-generation';
import { GDELT_ATTRIBUTION_NAME, GDELT_ATTRIBUTION_URL, type RadarCandidate } from '../src/lib/editorial-radar';
import { DAILY_AUTO_PROPOSAL_CAP, handleDailyProposalsJob, type DailyProposalsRepository } from '../src/lib/daily-proposals-job';

const SECRET = 'synthetic-cron-secret-with-at-least-32-characters';
const words = (n: number) => Array.from({ length: n }, () => 'evidencia').join(' ');

function sampleCandidate(index: number, origin: 'gdelt' | 'rss'): RadarCandidate {
  return {
    id: `${origin}-${index}`,
    origin,
    publisher: `medio${index}.example.org`,
    title: `Cobertura sintética número ${index} sobre transparencia pública`,
    sourceUrl: `https://medio${index}.example.org/nota/${index}`,
    observedAt: '2026-12-20T01:00:00.000Z',
    language: 'Spanish',
    sha256: String(index).repeat(64).slice(0, 64),
    attributionName: origin === 'gdelt' ? GDELT_ATTRIBUTION_NAME : `medio${index}.example.org`,
    attributionUrl: origin === 'gdelt' ? GDELT_ATTRIBUTION_URL : `https://medio${index}.example.org/rss`,
  };
}

function makeDraftForInput(sources: Array<{ id: string; outlet: string; url: string }>): WeeklyEditorialDraft {
  return {
    title: 'Análisis editorial sobre trazabilidad documental',
    report_text: words(430),
    comparison_text: words(95),
    changes: [],
    data_sources: sources.map((s) => ({ id: s.id, outlet: s.outlet, source_url: s.url })),
    figures: [],
    cited_headlines: [],
    quotes: [],
    outlet_contributions: [],
    accusations: [],
  };
}

function makeRepo(usedToday = 0, existing: string[] = []) {
  const attempts: EditorialAttemptRecord[] = [];
  const saved: Array<{ slug: string; titulo: string; analisis: string; estado: string }> = [];
  const repository: DailyProposalsRepository = {
    async countTodayAutoProposals() { return usedToday; },
    async existingReportKeys() { return new Set(existing); },
    async recordAttempt(attempt) { attempts.push(attempt); },
    async persistPending(record) { saved.push(record); return { id: `prop-${saved.length}` }; },
  };
  return { repository, attempts, saved };
}

function postRequest(secret?: string) {
  const headers = new Headers();
  if (secret !== undefined) headers.set('authorization', `Bearer ${secret}`);
  return new Request('https://preview.example.test/api/jobs/propuestas', { method: 'POST', headers });
}

test('auto proposals job fails closed on unauthorized CRON_SECRET or disabled flag', async () => {
  let constructed = 0;
  let discovered = 0;
  const base = {
    cronSecret: SECRET,
    enabled: false,
    discover: async () => { discovered += 1; return { candidates: [], stats: { gdeltCount: 0, rssCount: 0, errors: 0 } }; },
    createRepository: () => { constructed += 1; return makeRepo().repository; },
  };

  assert.equal((await handleDailyProposalsJob(postRequest(), base)).status, 401);
  assert.equal((await handleDailyProposalsJob(postRequest('wrong'), base)).status, 401);
  assert.equal((await handleDailyProposalsJob(postRequest(SECRET), base)).status, 404);
  assert.equal(constructed, 0);
  assert.equal(discovered, 0);
});

test('auto proposals job respects daily cap and avoids calling Gemini when quota is reached', async () => {
  const store = makeRepo(DAILY_AUTO_PROPOSAL_CAP);
  let generated = 0;
  const res = await handleDailyProposalsJob(postRequest(SECRET), {
    cronSecret: SECRET,
    enabled: true,
    discover: async () => { throw new Error('must not discover when daily cap is reached'); },
    generate: async () => { generated += 1; throw new Error('must not generate'); },
    createRepository: () => store.repository,
  });
  const body = await res.json() as { created: number; skipped_reason: string };
  assert.equal(res.status, 200);
  assert.equal(body.created, 0);
  assert.equal(body.skipped_reason, 'daily_proposal_cap_reached');
  assert.equal(generated, 0);
});

test('auto proposals job creates bounded pending drafts, skips duplicates, and preserves GDELT attribution', async () => {
  const prevGen = process.env.GEMINI_GENERADORA_API_KEY;
  process.env.GEMINI_GENERADORA_API_KEY = 'synthetic-free-gemini-key';
  const duplicate = sampleCandidate(1, 'gdelt');
  const freshGdelt = sampleCandidate(2, 'gdelt');
  const freshRss = sampleCandidate(3, 'rss');
  const extraRss = sampleCandidate(4, 'rss');
  const store = makeRepo(0, [duplicate.sourceUrl]);

  try {
    let fetchCalls = 0;
    const res = await handleDailyProposalsJob(postRequest(SECRET), {
      cronSecret: SECRET,
      enabled: true,
      maxPerRun: 2,
      discover: async () => ({
        candidates: [duplicate, freshGdelt, freshRss, extraRss],
        stats: { gdeltCount: 2, rssCount: 2, errors: 0 },
      }),
      sleeper: async () => undefined,
      fetcher: async (_url, init) => {
        fetchCalls += 1;
        const body = JSON.parse(String(init?.body)) as { contents: Array<{ parts: Array<{ text: string }> }> };
        const prompt = body.contents[0]?.parts[0]?.text ?? '';
        const usesGdelt = prompt.includes('gdelt-project');
        const sources = usesGdelt
          ? [
              { id: 'gdelt-project', outlet: GDELT_ATTRIBUTION_NAME, url: GDELT_ATTRIBUTION_URL },
              { id: 'primary-1', outlet: freshGdelt.publisher, url: freshGdelt.sourceUrl },
            ]
          : [{ id: 'primary-1', outlet: freshRss.publisher, url: freshRss.sourceUrl }];
        return Response.json({
          candidates: [{ content: { parts: [{ text: JSON.stringify(makeDraftForInput(sources)) }] } }],
        });
      },
      createRepository: () => store.repository,
    });

    const body = await res.json() as {
      created: number;
      publication: string;
      state: string;
      items: Array<{ origin: string; citedGdelt: boolean }>;
    };
    assert.equal(res.status, 200);
    assert.equal(body.publication, 'disabled');
    assert.equal(body.state, 'pending');
    assert.equal(body.created, 2);
    assert.equal(fetchCalls, 4);
    assert.equal(store.attempts.length, 4);
    assert.equal(store.saved.length, 2);
    assert.equal(store.saved.every((row) => row.estado === 'pending'), true);

    assert.deepEqual(body.items, [
      { id: 'prop-1', origin: 'gdelt', citedGdelt: true },
      { id: 'prop-2', origin: 'rss', citedGdelt: false },
    ]);

    const firstAnalisis = JSON.parse(store.saved[0]!.analisis) as {
      discovery_origin: string;
      discovery_attribution: { name: string; url: string };
      data_sources: Array<{ outlet: string; source_url: string }>;
    };
    assert.equal(firstAnalisis.discovery_origin, 'gdelt');
    assert.equal(firstAnalisis.discovery_attribution.name, GDELT_ATTRIBUTION_NAME);
    assert.equal(firstAnalisis.discovery_attribution.url, GDELT_ATTRIBUTION_URL);
    assert.equal(firstAnalisis.data_sources.some((s) => s.source_url === GDELT_ATTRIBUTION_URL), true);
  } finally {
    if (prevGen === undefined) delete process.env.GEMINI_GENERADORA_API_KEY;
    else process.env.GEMINI_GENERADORA_API_KEY = prevGen;
  }
});
