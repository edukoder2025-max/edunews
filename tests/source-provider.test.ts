import assert from 'node:assert/strict';
import test from 'node:test';
import { normalizeProviderRecords, ProviderRecordSchema } from '../src/lib/source-provider';

const sample = {
  providerId: 'fixture-provider',
  providerRecordId: 'fixture-1',
  publisher: 'Medio sintético',
  title: '  Titular   DE prueba  ',
  sourceUrl: 'https://example.test/story/1?utm_source=fixture#section',
  publishedAt: '2026-12-08T12:00:00-03:00',
  language: 'es-AR',
};

test('provider contract accepts only minimum traceable metadata and rejects article bodies', () => {
  assert.equal(ProviderRecordSchema.safeParse(sample).success, true);
  assert.equal(ProviderRecordSchema.safeParse({ ...sample, body: 'must not enter the pipeline' }).success, false);
  assert.equal(ProviderRecordSchema.safeParse({ ...sample, description: 'copied excerpt' }).success, false);
});

test('normalizes title and URL, computes stable hash, and preserves source traceability', () => {
  const [record] = normalizeProviderRecords([sample]);
  assert.ok(record);
  assert.equal(record.title, 'Titular DE prueba');
  assert.equal(record.normalizedTitle, 'titular de prueba');
  assert.equal(record.sourceUrl, 'https://example.test/story/1?utm_source=fixture');
  assert.equal(record.publishedAt, '2026-12-08T15:00:00.000Z');
  assert.equal(record.providerId, 'fixture-provider');
  assert.equal(record.publisher, 'Medio sintético');
  assert.match(record.sha256, /^[0-9a-f]{64}$/);
  assert.equal(Object.hasOwn(record, 'body'), false);
});

test('deduplicates identical canonical URL and normalized title within a provider batch', () => {
  const output = normalizeProviderRecords([
    sample,
    { ...sample, title: 'TITULAR DE PRUEBA', sourceUrl: 'https://example.test/story/1?utm_source=fixture#other' },
  ]);
  assert.equal(output.length, 1);
});

test('rejects unsafe URL schemes and embedded credentials', () => {
  assert.equal(ProviderRecordSchema.safeParse({ ...sample, sourceUrl: 'javascript:alert(1)' }).success, false);
  assert.throws(() => normalizeProviderRecords([{ ...sample, sourceUrl: 'https://user:pass@example.test/story' }]));
});
