import { createHash } from 'node:crypto';

export const MINIMUM_GROUP_SOURCES = 3;
export const DEFAULT_GROUPING_LIMIT = 200;
export const GROUPING_METHOD = 'tfidf-cosine+jaccard-v1';

const STOP_WORDS = new Set([
  'a', 'al', 'algo', 'ante', 'bajo', 'cada', 'como', 'con', 'contra', 'cual', 'cuando', 'de', 'del',
  'desde', 'donde', 'durante', 'e', 'el', 'ella', 'ellas', 'ellos', 'en', 'entre', 'era', 'es', 'esa',
  'esas', 'ese', 'eso', 'esos', 'esta', 'está', 'están', 'estas', 'este', 'esto', 'estos', 'fue', 'ha',
  'hace', 'hacia', 'han', 'hasta', 'hay', 'la', 'las', 'le', 'les', 'lo', 'los', 'más', 'me', 'menos',
  'mi', 'mis', 'muy', 'no', 'o', 'para', 'pero', 'por', 'porque', 'que', 'se', 'sin', 'sobre', 'su',
  'sus', 'también', 'tras', 'un', 'una', 'unas', 'uno', 'unos', 'y', 'ya', 'the', 'a', 'an', 'and',
  'for', 'from', 'in', 'is', 'of', 'on', 'to', 'with',
].map((word) => word.normalize('NFKD').replace(/[\u0300-\u036f]/g, '')));

export interface ComparisonHeadline {
  id: string;
  mediumId: string;
  mediumName: string;
  title: string;
  sourceUrl: string;
  publishedAt: string | null;
}

export interface ComparisonGroup {
  slug: string;
  title: string;
  analysis: string;
  method: typeof GROUPING_METHOD;
  members: ComparisonHeadline[];
  distinctSources: number;
  similarity: number;
}

function words(value: string): string[] {
  return value.normalize('NFKD').replace(/[\u0300-\u036f]/g, '').toLocaleLowerCase('es-AR')
    .match(/[\p{L}\p{N}]+/gu)?.filter((word) => word.length > 2 && !STOP_WORDS.has(word)) ?? [];
}

export function lexicalTokens(value: string): string[] {
  return words(value);
}

function jaccard(left: Set<string>, right: Set<string>): number {
  const intersection = [...left].filter((word) => right.has(word)).length;
  const union = new Set([...left, ...right]).size;
  return union ? intersection / union : 0;
}

function createTfidfVectors(titles: string[]): Map<string, number>[] {
  const tokenSets = titles.map((title) => new Set(words(title)));
  const documentFrequency = new Map<string, number>();
  for (const tokens of tokenSets) {
    for (const token of tokens) documentFrequency.set(token, (documentFrequency.get(token) ?? 0) + 1);
  }
  const totalDocuments = Math.max(titles.length, 1);
  return titles.map((title) => {
    const tokens = words(title);
    const frequencies = new Map<string, number>();
    for (const token of tokens) frequencies.set(token, (frequencies.get(token) ?? 0) + 1);
    const vector = new Map<string, number>();
    for (const [token, frequency] of frequencies) {
      const tf = 1 + Math.log(frequency);
      const idf = Math.log((totalDocuments + 1) / ((documentFrequency.get(token) ?? 0) + 1)) + 1;
      vector.set(token, tf * idf);
    }
    const norm = Math.sqrt([...vector.values()].reduce((sum, weight) => sum + weight * weight, 0));
    if (norm > 0) for (const [token, weight] of vector) vector.set(token, weight / norm);
    return vector;
  });
}

function cosine(left: Map<string, number>, right: Map<string, number>): number {
  let score = 0;
  for (const [token, weight] of left) score += weight * (right.get(token) ?? 0);
  return score;
}

function similarity(leftIndex: number, rightIndex: number, headlines: ComparisonHeadline[], vectors: Map<string, number>[]): number {
  const cosineScore = cosine(vectors[leftIndex], vectors[rightIndex]);
  const jaccardScore = jaccard(new Set(words(headlines[leftIndex].title)), new Set(words(headlines[rightIndex].title)));
  // Both metrics must contribute; exact short-title overlap alone is not enough.
  return 0.7 * cosineScore + 0.3 * jaccardScore;
}

function hashIds(headlines: ComparisonHeadline[]): string {
  const ids = headlines.map((item) => item.id).sort().join('|');
  return createHash('sha256').update(ids).digest('hex').slice(0, 20);
}

function makeGroup(members: ComparisonHeadline[], indices: number[], vectors: Map<string, number>[], headlines: ComparisonHeadline[], threshold: number): ComparisonGroup {
  const frequency = new Map<string, number>();
  for (const member of members) {
    for (const token of new Set(words(member.title))) frequency.set(token, (frequency.get(token) ?? 0) + 1);
  }
  const sharedTerms = [...frequency]
    .filter(([, count]) => count >= Math.ceil(members.length * 0.6))
    .sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0], 'es'))
    .slice(0, 3)
    .map(([word]) => word);
  const sourceNames = [...new Set(members.map((member) => member.mediumName))].sort((a, b) => a.localeCompare(b, 'es'));
  let pairTotal = 0;
  let pairCount = 0;
  for (let left = 0; left < indices.length; left += 1) {
    for (let right = left + 1; right < indices.length; right += 1) {
      pairTotal += similarity(indices[left], indices[right], headlines, vectors);
      pairCount += 1;
    }
  }
  const averageSimilarity = pairCount ? pairTotal / pairCount : 0;
  const topic = sharedTerms.length ? `Coincidencia léxica: ${sharedTerms.join(', ')}` : 'Coincidencia léxica entre titulares';
  const analysis = `${topic}. Criterio ${GROUPING_METHOD}: 70% coseno TF-IDF y 30% Jaccard; similitud media ${averageSimilarity.toFixed(3)}, umbral medio ${threshold.toFixed(2)} y mínimo por par ${(threshold * 0.8).toFixed(2)}. Reúne ${members.length} titulares de ${sourceNames.length} medios. La similitud textual no confirma que describan el mismo hecho ni permite inferir intención, sesgo o coordinación; requiere revisión editorial.`;
  return {
    slug: `comparativa-${hashIds(members)}`,
    title: topic.slice(0, 240),
    analysis,
    method: GROUPING_METHOD,
    members: [...members].sort((a, b) => (a.publishedAt ?? '').localeCompare(b.publishedAt ?? '') || a.id.localeCompare(b.id)),
    distinctSources: sourceNames.length,
    similarity: Number(averageSimilarity.toFixed(4)),
  };
}

/** Deterministic, conservative clustering. A headline can join at most one group per outlet. */
export function groupSimilarHeadlines(
  input: ComparisonHeadline[],
  options: { minimumSources?: number; threshold?: number; maxItems?: number } = {},
): ComparisonGroup[] {
  const minimumSources = Math.max(3, options.minimumSources ?? MINIMUM_GROUP_SOURCES);
  const threshold = options.threshold ?? 0.34;
  const maxItems = Math.min(500, Math.max(3, options.maxItems ?? DEFAULT_GROUPING_LIMIT));
  const headlines = [...input]
    .filter((item) => item.id && item.mediumId && item.mediumName && item.title && /^https?:\/\//i.test(item.sourceUrl))
    .sort((a, b) => (a.publishedAt ?? '').localeCompare(b.publishedAt ?? '') || a.id.localeCompare(b.id))
    .slice(0, maxItems);
  if (headlines.length < minimumSources) return [];

  const vectors = createTfidfVectors(headlines.map((item) => item.title));
  const clusters: number[][] = [];
  for (let index = 0; index < headlines.length; index += 1) {
    const headline = headlines[index];
    let bestCluster: number[] | null = null;
    let bestScore = -1;
    for (const cluster of clusters) {
      if (cluster.some((memberIndex) => headlines[memberIndex].mediumId === headline.mediumId)) continue;
      const scores = cluster.map((memberIndex) => similarity(index, memberIndex, headlines, vectors));
      const averageScore = scores.reduce((sum, score) => sum + score, 0) / scores.length;
      if (scores.every((score) => score >= threshold * 0.8) && averageScore >= threshold && averageScore > bestScore) {
        bestCluster = cluster;
        bestScore = averageScore;
      }
    }
    if (bestCluster) bestCluster.push(index);
    else clusters.push([index]);
  }

  return clusters
    .filter((indices) => new Set(indices.map((index) => headlines[index].mediumId)).size >= minimumSources)
    .map((indices) => makeGroup(indices.map((index) => headlines[index]), indices, vectors, headlines, threshold))
    .sort((a, b) => a.slug.localeCompare(b.slug));
}

/** Describes only visible token differences. It never infers why a headline changed. */
export function explainHeadlineChange(previousTitle: string, currentTitle: string): string {
  const previous = new Set(words(previousTitle));
  const current = new Set(words(currentTitle));
  const added = [...current].filter((word) => !previous.has(word)).slice(0, 6);
  const removed = [...previous].filter((word) => !current.has(word)).slice(0, 6);
  if (added.length === 0 && removed.length === 0) {
    return 'La redacción cambió, pero no se detectan diferencias léxicas en los términos comparados. Esto describe texto observable; no permite inferir motivos ni efectos.';
  }
  const additions = added.length ? `Se incorporan: ${added.join(', ')}.` : '';
  const removals = removed.length ? `Ya no aparecen: ${removed.join(', ')}.` : '';
  return `Diferencias léxicas observadas. ${additions} ${removals} La comparación describe texto y no permite inferir motivos, intención ni efectos en la cobertura.`.replace(/\s+/g, ' ').trim();
}

export function wordCount(value: string): number {
  return value.trim().split(/\s+/).filter(Boolean).length;
}
