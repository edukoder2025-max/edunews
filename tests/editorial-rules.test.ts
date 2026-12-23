import assert from 'node:assert/strict';
import test from 'node:test';
import {
  editorialWordCount,
  validateWeeklyEditorialDraft,
  type WeeklyEditorialDraft,
} from '../src/lib/reglas';
import { reviewEditorialDraft, MAX_EDITORIAL_CORRECTION_CYCLES, EDITORIAL_RUBRIC, type EditorialProvider } from '../src/lib/editora';
import { handleWeeklyReportDraft } from '../src/lib/weekly-report-draft';

const SOURCE_URL = 'https://synthetic.example.test/evidence/1';
const CRON_SECRET = 'synthetic-weekly-draft-secret-at-least-32-characters';
const comparisonText = Array.from({ length: 100 }, () => 'observación').join(' ');

function draft(): WeeklyEditorialDraft {
  const words = Array.from({ length: 400 }, () => 'observación');
  words[200] = '24'; // Synthetic figure with an explicit source record below.
  return {
    title: 'Informe semanal sintético de prueba',
    report_text: words.join(' '),
    comparison_text: comparisonText,
    changes: ['Cambió la secuencia del titular; esta descripción se limita a diferencias observables y no atribuye motivos.'],
    data_sources: [{ id: 'synthetic-source-1', outlet: 'Medio Sintético', source_url: SOURCE_URL }],
    figures: [{ value: 24, label: 'menciones de prueba', data_source_id: 'synthetic-source-1' }],
    cited_headlines: [{ headline: 'Titular sintético de prueba', source_url: SOURCE_URL, data_source_id: 'synthetic-source-1' }],
    quotes: [{ text: 'Esta es una cita sintética breve para probar atribución.', source_url: SOURCE_URL, data_source_id: 'synthetic-source-1' }],
    outlet_contributions: [{ outlet: 'Medio Sintético', attributed_words: 120, data_source_ids: ['synthetic-source-1'] }],
    accusations: [],
  };
}

function reportRequest(body: unknown, options: { secret?: string; method?: string; contentType?: string } = {}) {
  return new Request('https://site.example.test/api/reports/weekly-draft', {
    method: options.method ?? 'POST',
    headers: {
      authorization: `Bearer ${options.secret ?? CRON_SECRET}`,
      'content-type': options.contentType ?? 'application/json',
    },
    ...((options.method ?? 'POST') === 'GET' || (options.method ?? 'POST') === 'HEAD' ? {} : { body: JSON.stringify(body) }),
  });
}

test('synthetic weekly draft meets Phase 4 length, evidence, citation, quote and outlet rules', () => {
  const result = validateWeeklyEditorialDraft(draft());
  assert.equal(result.valid, true, JSON.stringify(result.issues));
  assert.equal(result.report_word_count, 400);
  assert.equal(result.comparison_word_count, 100);
  assert.ok(result.issues.every((issue) => issue.severity !== 'error'));
});

test('blocks unsupported figures, uncited headlines, long quotes and overlong change notes', () => {
  const value = draft();
  value.report_text = value.report_text.replace('observación observación', 'observación 731 observación');
  value.cited_headlines[0].source_url = 'https://other.synthetic.example.test/unrelated';
  value.quotes[0].text = Array.from({ length: 16 }, () => 'cita').join(' ');
  value.changes[0] = Array.from({ length: 61 }, () => 'cambio').join(' ');
  const result = validateWeeklyEditorialDraft(value);
  const codes = new Set(result.issues.map((issue) => issue.code));
  assert.equal(result.valid, false);
  assert.ok(codes.has('unbacked_figure'));
  assert.ok(codes.has('headline_citation_required'));
  assert.ok(codes.has('quote_too_long'));
  assert.ok(codes.has('change_too_long'));
});

test('rejects unbacked numerals even when they appear in the title', () => {
  const value = draft();
  value.title = 'Informe de 2026';
  const result = validateWeeklyEditorialDraft(value);
  assert.ok(result.issues.some((issue) => issue.code === 'unbacked_figure' && issue.path === 'title'));
});

test('limits each outlet to 40 percent unless an evidence-backed justification is supplied', () => {
  const value = draft();
  value.outlet_contributions[0].attributed_words = 200;
  let result = validateWeeklyEditorialDraft(value);
  assert.ok(result.issues.some((issue) => issue.code === 'outlet_share_over_limit'));
  value.outlet_contributions[0].justification = 'La evidencia disponible requiere este foco excepcional.';
  value.outlet_contributions[0].justification_data_source_ids = ['synthetic-source-1'];
  result = validateWeeklyEditorialDraft(value);
  assert.equal(result.valid, true);
  assert.ok(result.issues.some((issue) => issue.code === 'outlet_share_exception' && issue.severity === 'warning'));
});

test('flags unsupported accusations and retains human-review warning for evidenced allegations', () => {
  const value = draft();
  value.report_text = value.report_text.replace('observación observación', 'el medio mintió observación');
  let result = validateWeeklyEditorialDraft(value);
  assert.ok(result.issues.some((issue) => issue.code === 'unsupported_accusation'));
  value.accusations = [{ claim: 'El medio mintió', data_source_ids: ['synthetic-source-1'] }];
  result = validateWeeklyEditorialDraft(value);
  assert.equal(result.valid, true);
  assert.ok(result.issues.some((issue) => issue.code === 'accusation_human_review' && issue.severity === 'warning'));
});

test('editora rubric has seven 0-10 criteria, bounded corrections, and routes approval only to human review', async () => {
  assert.deepEqual(EDITORIAL_RUBRIC, ['fidelity', 'neutrality', 'caution', 'originality', 'source', 'clarity', 'format']);
  assert.equal(MAX_EDITORIAL_CORRECTION_CYCLES, 3);
  const invalid = draft();
  invalid.comparison_text = 'Demasiado corto';
  let calls = 0;
  const correctingProvider: EditorialProvider = {
    review: ({ validation }) => {
      const value = validation.valid ? 9 : 2;
      return { scores: { fidelity: value, neutrality: value, caution: value, originality: value, source: value, clarity: value, format: value }, notes: [] };
    },
    correct: ({ draft: current }) => { calls += 1; return draft(); },
  };
  const approved = await reviewEditorialDraft(invalid, correctingProvider);
  assert.equal(calls, 1);
  assert.equal(approved.correction_cycles, 1);
  assert.equal(approved.state, 'pendiente_humano');
  assert.equal(approved.publication, 'disabled');
  assert.ok(!('published' in approved));

  calls = 0;
  const unresolved = await reviewEditorialDraft(invalid, {
    review: () => ({ scores: { fidelity: 2, neutrality: 2, caution: 2, originality: 2, source: 2, clarity: 2, format: 2 }, notes: [] }),
    correct: ({ draft: current }) => { calls += 1; return current; },
  });
  assert.equal(calls, 3);
  assert.equal(unresolved.correction_cycles, 3);
  assert.equal(unresolved.state, 'necesita_humano');
  assert.equal(unresolved.publication, 'disabled');

  const initiallyValid = await reviewEditorialDraft(draft());
  assert.equal(initiallyValid.state, 'pendiente_humano');
  assert.equal(initiallyValid.correction_cycles, 0);
});

test('weekly draft endpoint is authenticated, stateless and cannot publish or persist', async () => {
  let response = await handleWeeklyReportDraft(reportRequest(draft(), { secret: 'wrong-secret' }), CRON_SECRET);
  assert.equal(response.status, 401);
  response = await handleWeeklyReportDraft(reportRequest(draft()), CRON_SECRET);
  assert.equal(response.status, 200);
  const body = await response.json() as Record<string, unknown>;
  assert.equal(body.state, 'pendiente_humano');
  assert.equal(body.publication, 'disabled');
  assert.equal(body.persistence, 'none');
  assert.equal(body.review_required, true);
  assert.equal(response.headers.get('cache-control'), 'no-store, max-age=0');

  const invalid = draft();
  invalid.report_text = 'Corto';
  response = await handleWeeklyReportDraft(reportRequest(invalid), CRON_SECRET);
  assert.equal(response.status, 200);
  assert.equal((await response.json() as { state: string }).state, 'necesita_humano');
});

test('weekly report endpoint checks request contract and has no publishing/database/model adapter', async () => {
  assert.equal((await handleWeeklyReportDraft(reportRequest(draft(), { method: 'GET' }), CRON_SECRET)).status, 405);
  assert.equal((await handleWeeklyReportDraft(reportRequest(draft(), { contentType: 'text/plain' }), CRON_SECRET)).status, 415);
  const response = await handleWeeklyReportDraft(reportRequest({ unexpected: true }), CRON_SECRET);
  assert.equal(response.status, 400);
  const source = await import('node:fs/promises').then((fs) => fs.readFile(new URL('../src/lib/weekly-report-draft.ts', import.meta.url), 'utf8'));
  assert.doesNotMatch(source, /createAdminSupabaseClient|createPublicSupabaseClient|gemini|openai|supabase\.from\(|\.insert\(|published|publish\(/i);
});

