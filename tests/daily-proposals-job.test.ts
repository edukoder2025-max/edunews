import assert from 'node:assert/strict';
import test from 'node:test';
import {
  handleDailyProposalsJob,
  runBoundedProposalsGeneration,
  type DailyProposalsRepository,
} from '../src/lib/daily-proposals-job';

const SECRET = 'synthetic-cron-secret-with-at-least-32-characters';

function makeRepo(): DailyProposalsRepository {
  return {
    async countTodayAutoProposals() { return 0; },
    async existingReportKeys() { return new Set(); },
    async recordAttempt() { throw new Error('must never record Gemini attempt'); },
    async persistPending() { throw new Error('must never persist URL-only draft'); },
  };
}

function postRequest(secret?: string) {
  const headers = new Headers();
  if (secret !== undefined) headers.set('authorization', `Bearer ${secret}`);
  return new Request('https://preview.example.test/api/jobs/propuestas', { method: 'POST', headers });
}

test('auto proposals job fails closed on unauthorized CRON_SECRET and returns 410 when authorized', async () => {
  const base = {
    cronSecret: SECRET,
    enabled: true,
    discover: async () => { throw new Error('must not discover'); },
    createRepository: () => makeRepo(),
  };

  assert.equal((await handleDailyProposalsJob(postRequest(), base)).status, 401);
  assert.equal((await handleDailyProposalsJob(postRequest('wrong'), base)).status, 401);

  const authorizedRes = await handleDailyProposalsJob(postRequest(SECRET), base);
  assert.equal(authorizedRes.status, 410);
  const body = await authorizedRes.json() as { error: string; created: number; publication: string };
  assert.equal(body.error, 'url_only_generation_disabled');
  assert.equal(body.created, 0);
  assert.equal(body.publication, 'disabled');
});

test('runBoundedProposalsGeneration is hard-disabled with 410 per the editorial guide', async () => {
  const res = await runBoundedProposalsGeneration();
  assert.equal(res.status, 410);
  const body = await res.json() as { error: string };
  assert.equal(body.error, 'url_only_generation_disabled');
});
