import test from 'node:test';
import assert from 'node:assert/strict';
import { explainHeadlineChange, groupSimilarHeadlines, MINIMUM_GROUP_SOURCES, wordCount, type ComparisonHeadline } from '../src/lib/comparisons';

const fixture: ComparisonHeadline[] = [
  { id: 'h1', mediumId: 'm1', mediumName: 'Medio Uno', title: 'Diputados aprueban la reforma laboral tras debate en el Congreso', sourceUrl: 'https://uno.example/a', publishedAt: '2026-01-01T10:00:00Z' },
  { id: 'h2', mediumId: 'm2', mediumName: 'Medio Dos', title: 'Congreso: Diputados aprobaron reforma laboral luego del debate', sourceUrl: 'https://dos.example/b', publishedAt: '2026-01-01T11:00:00Z' },
  { id: 'h3', mediumId: 'm3', mediumName: 'Medio Tres', title: 'La reforma laboral fue aprobada por diputados tras debate parlamentario', sourceUrl: 'https://tres.example/c', publishedAt: '2026-01-01T12:00:00Z' },
];

test('agrupa cobertura sintética solo con tres medios y registra criterios cautelosos', () => {
  assert.equal(MINIMUM_GROUP_SOURCES, 3);
  const groups = groupSimilarHeadlines(fixture);
  assert.equal(groups.length, 1);
  assert.equal(groups[0].distinctSources, 3);
  assert.equal(groups[0].members.length, 3);
  assert.match(groups[0].slug, /^comparativa-[a-f0-9]{20}$/);
  assert.match(groups[0].analysis, /no confirma que describan el mismo hecho/);
  assert.match(groups[0].analysis, /intención, sesgo o coordinación/);
});

test('no crea grupo con solo dos medios ni permite que una misma fuente cuente varias veces', () => {
  assert.equal(groupSimilarHeadlines(fixture.slice(0, 2)).length, 0);
  const repeatedOutlet = fixture.map((item) => ({ ...item, mediumId: 'same-medium' }));
  assert.equal(groupSimilarHeadlines(repeatedOutlet).length, 0);
});

test('mantiene agrupación determinista y deja fuera titulares no relacionados', () => {
  const unrelated = { ...fixture[2], id: 'h4', mediumId: 'm4', mediumName: 'Medio Cuatro', title: 'Pronóstico del tiempo: anuncian lluvias intensas en la costa', sourceUrl: 'https://cuatro.example/d' };
  const first = groupSimilarHeadlines([...fixture, unrelated]);
  const second = groupSimilarHeadlines([unrelated, ...fixture]);
  assert.deepEqual(first.map(({ slug, members }) => [slug, members.map((member) => member.id)]), second.map(({ slug, members }) => [slug, members.map((member) => member.id)]));
  assert.equal(first.length, 1);
  assert.equal(first[0].members.length, 3);
});

test('explica cambios observables sin inferir motivos y siempre queda debajo de 60 palabras', () => {
  const explanation = explainHeadlineChange('Gobierno anuncia reforma laboral', 'Gobierno presenta cambios importantes en reforma laboral');
  assert.ok(wordCount(explanation) <= 60);
  assert.match(explanation, /Diferencias léxicas observadas/);
  assert.match(explanation, /no permite inferir motivos/);
  assert.doesNotMatch(explanation, /decidió|buscó|intentó/);
  assert.ok(wordCount(explainHeadlineChange('a '.repeat(80), 'b '.repeat(80))) <= 60);
});
