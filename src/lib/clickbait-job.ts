import { timingSafeEqual } from 'node:crypto';
import { ClickbaitHeadlineSchema, CLICKBAIT_CRITERIA, overallClickbaitScore, type ClickbaitHeadline } from '../../schemas/clickbait';
import { GeminiQuotaError, type ClickbaitAnalyzer, type UsageLedger } from './gemini';

export const CLICKBAIT_BATCH_SIZE = 25;
export const CLICKBAIT_JOB_ROUTE = '/api/jobs/clickbait';

export interface ClickbaitScoreRow {
  titular_id: string;
  criterio: (typeof CLICKBAIT_CRITERIA)[number];
  puntaje: number;
  fundamento: string;
}

export interface ClickbaitJobRepository extends UsageLedger {
  fetchUnscored(limit: number): Promise<unknown[]>;
  fetchScoredHashes(): Promise<Set<string>>;
  storeScores(rows: ClickbaitScoreRow[]): Promise<void>;
}

export interface ClickbaitJobDependencies {
  cronSecret: string | undefined;
  enabled: boolean;
  createRepository: () => ClickbaitJobRepository;
  createAnalyzer: (ledger: UsageLedger) => ClickbaitAnalyzer;
}

function jsonResponse(status: number, body: unknown): Response {
  return Response.json(body, { status, headers: { 'Cache-Control': 'no-store, max-age=0' } });
}

function authorized(header: string | null, secret: string | undefined): boolean {
  if (!secret || secret.length < 32 || !header) return false;
  const match = /^Bearer (.+)$/.exec(header);
  if (!match) return false;
  const expected = Buffer.from(secret, 'utf8');
  const supplied = Buffer.from(match[1], 'utf8');
  return expected.length === supplied.length && timingSafeEqual(expected, supplied);
}

/** Auth and feature gate run before constructing a privileged repository or touching storage. */
export async function handleClickbaitJob(request: Request, deps: ClickbaitJobDependencies): Promise<Response> {
  if (request.method !== 'POST' || !authorized(request.headers.get('authorization'), deps.cronSecret)) {
    return jsonResponse(401, { error: 'unauthorized' });
  }
  if (!deps.enabled) return jsonResponse(503, { error: 'clickbait_job_disabled' });

  let repository: ClickbaitJobRepository;
  try { repository = deps.createRepository(); } catch {
    return jsonResponse(503, { error: 'clickbait_storage_unavailable' });
  }

  try {
    const [rawRows, scoredHashes] = await Promise.all([
      repository.fetchUnscored(200),
      repository.fetchScoredHashes(),
    ]);
    const selected: ClickbaitHeadline[] = [];
    const seenHashes = new Set(scoredHashes);
    for (const row of rawRows) {
      const parsed = ClickbaitHeadlineSchema.safeParse(row);
      if (!parsed.success || seenHashes.has(parsed.data.titleHash)) continue;
      seenHashes.add(parsed.data.titleHash);
      selected.push(parsed.data);
      if (selected.length === CLICKBAIT_BATCH_SIZE) break;
    }
    if (selected.length === 0) return jsonResponse(200, { ok: true, processed: 0, skipped: rawRows.length });

    const analyzer = deps.createAnalyzer(repository);
    let processed = 0;
    for (const headline of selected) {
      const analysis = await analyzer.analyze({ title: headline.title, sourceUrl: headline.sourceUrl });
      // Persistence happens only after the complete strict response has validated.
      const rows: ClickbaitScoreRow[] = analysis.criterios.map((item) => ({
        titular_id: headline.id,
        criterio: item.criterio,
        puntaje: item.puntaje,
        fundamento: item.fundamento,
      }));
      await repository.storeScores(rows);
      processed += 1;
    }
    return jsonResponse(200, { ok: true, processed, batch_size: CLICKBAIT_BATCH_SIZE, remaining_hint: Math.max(rawRows.length - processed, 0) });
  } catch (error) {
    if (error instanceof GeminiQuotaError) return jsonResponse(429, { error: 'daily_gemini_quota_reached' });
    return jsonResponse(503, { error: 'clickbait_job_failed' });
  }
}

export function rowsForHeadline(headlineId: string, analysis: Parameters<typeof overallClickbaitScore>[0]): ClickbaitScoreRow[] {
  if (!/^[0-9a-f-]{36}$/i.test(headlineId)) throw new Error('Invalid headline id');
  return analysis.criterios.map(({ criterio, puntaje, fundamento }) => ({ titular_id: headlineId, criterio, puntaje, fundamento }));
}
