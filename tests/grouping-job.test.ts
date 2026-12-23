import test from 'node:test';
import assert from 'node:assert/strict';
import { GROUPING_BATCH_LIMIT, handleGroupingJob, type GroupingJobRepository } from '../src/lib/grouping-job';
import type { ComparisonGroup, ComparisonHeadline } from '../src/lib/comparisons';

const secret = 'test-only-secret-0123456789-abcdefgh';
const headlines: ComparisonHeadline[] = [
  { id: 'a1', mediumId: 'a', mediumName: 'A', title: 'Diputados aprueban reforma laboral tras debate', sourceUrl: 'https://a.example/1', publishedAt: null },
  { id: 'b1', mediumId: 'b', mediumName: 'B', title: 'Reforma laboral aprobada por diputados luego del debate', sourceUrl: 'https://b.example/1', publishedAt: null },
  { id: 'c1', mediumId: 'c', mediumName: 'C', title: 'Debate: Diputados aprobaron la reforma laboral', sourceUrl: 'https://c.example/1', publishedAt: null },
];

function request(auth = `Bearer ${secret}`, method = 'POST') {
  return new Request('https://local.test/api/jobs/agrupacion', { method, headers: { authorization: auth } });
}

function fakeRepository(overrides: Partial<GroupingJobRepository> = {}) {
  const state = { writes: 0, fetchedLimit: 0, attached: 0 };
  const repository: GroupingJobRepository = {
    async fetchPublishedHeadlines(limit) { state.fetchedLimit = limit; return headlines; },
    async fetchGroupedHeadlineIds() { return new Set<string>(); },
    async createOrGetGroup(_group: ComparisonGroup) { state.writes += 1; return 'draft-group-id'; },
    async attachHeadlines(_groupId: string, ids: string[]) { state.attached += ids.length; },
    ...overrides,
  };
  return { repository, state };
}

test('autenticación y feature gate fallan antes de construir el repositorio', async () => {
  let created = 0;
  const deps = { cronSecret: secret, enabled: false, createRepository: () => { created += 1; return fakeRepository().repository; } };
  assert.equal((await handleGroupingJob(request('Bearer wrong'), deps)).status, 401);
  assert.equal((await handleGroupingJob(request(), deps)).status, 503);
  assert.equal(created, 0);
  assert.equal((await handleGroupingJob(request(`Bearer ${secret}`, 'GET'), { ...deps, enabled: true })).status, 401);
});

test('genera exclusivamente grupos provisionales idempotentes a través del contrato del repo', async () => {
  const fake = fakeRepository();
  const response = await handleGroupingJob(request(), { cronSecret: secret, enabled: true, createRepository: () => fake.repository });
  assert.equal(response.status, 200);
  const body = await response.json();
  assert.equal(body.groups_saved_as_draft, 1);
  assert.equal(body.minimum_distinct_sources, 3);
  assert.equal(body.method, 'tfidf-cosine+jaccard-v1');
  assert.equal(fake.state.fetchedLimit, GROUPING_BATCH_LIMIT);
  assert.equal(fake.state.writes, 1);
  assert.equal(fake.state.attached, 3);
  assert.equal(JSON.stringify(body).includes('title'), false);
});

test('no modifica entradas ya vinculadas ni guarda salida cuando no quedan candidatos', async () => {
  const fake = fakeRepository({ async fetchGroupedHeadlineIds() { return new Set(['a1', 'b1', 'c1']); } });
  const response = await handleGroupingJob(request(), { cronSecret: secret, enabled: true, createRepository: () => fake.repository });
  assert.equal(response.status, 200);
  assert.equal((await response.json()).groups_saved_as_draft, 0);
  assert.equal(fake.state.writes, 0);
});
