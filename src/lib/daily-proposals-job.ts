import { timingSafeEqual } from 'node:crypto';
import type { DiscoverRadarResult } from './editorial-radar';
import type { EditorialAttemptRecord } from './editorial-generation';
import type { PendingEditorialRecord } from './editorial-draft-service';

export const DAILY_AUTO_PROPOSAL_CAP = 3;
export const DEFAULT_AUTO_PROPOSALS_PER_RUN = 2;
export const URL_ONLY_GENERATION_DISABLED_MESSAGE =
  'La guía editorial prohíbe generar borradores desde una URL sin notas del editor ni fuente primaria revisada.';

export interface DailyProposalsRepository {
  countTodayAutoProposals(): Promise<number>;
  existingReportKeys(): Promise<Set<string>>;
  recordAttempt(attempt: EditorialAttemptRecord): Promise<void>;
  persistPending(record: PendingEditorialRecord): Promise<{ id: string }>;
}

export interface RunBoundedProposalsOptions {
  maxPerRun?: number;
  discover?: () => Promise<DiscoverRadarResult>;
  createRepository: () => DailyProposalsRepository;
  fetcher?: typeof fetch;
  sleeper?: (ms: number) => Promise<void>;
}

export interface DailyProposalsDependencies extends RunBoundedProposalsOptions {
  cronSecret: string | undefined;
  enabled: boolean;
}

function jsonResponse(status: number, body: unknown): Response {
  return Response.json(body, {
    status,
    headers: { 'Cache-Control': 'no-store, max-age=0', 'X-Content-Type-Options': 'nosniff' },
  });
}

function authorized(header: string | null, configuredSecret: string | undefined): boolean {
  if (!configuredSecret || configuredSecret.length < 32 || !header) return false;
  const match = /^Bearer (.+)$/.exec(header);
  if (!match) return false;
  const expected = Buffer.from(configuredSecret, 'utf8');
  const supplied = Buffer.from(match[1], 'utf8');
  return expected.length === supplied.length && timingSafeEqual(expected, supplied);
}

/**
 * URL-only automatic draft generation is hard-disabled per the editorial guide:
 * "Nada se escribe a partir de una URL. Se escribe a partir de las notas del editor."
 */
export async function runBoundedProposalsGeneration(_options?: Partial<RunBoundedProposalsOptions>): Promise<Response> {
  return jsonResponse(410, {
    error: 'url_only_generation_disabled',
    message: URL_ONLY_GENERATION_DISABLED_MESSAGE,
    created: 0,
    publication: 'disabled',
  });
}

/** Fails closed with 401 when unauthorized and 410 when authorized because URL-only drafting is disabled. */
export async function handleDailyProposalsJob(
  request: Request,
  dependencies: DailyProposalsDependencies,
): Promise<Response> {
  if (!authorized(request.headers.get('authorization'), dependencies.cronSecret)) {
    return jsonResponse(401, { error: 'unauthorized' });
  }
  return runBoundedProposalsGeneration(dependencies);
}
