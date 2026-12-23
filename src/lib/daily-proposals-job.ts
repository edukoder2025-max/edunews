import { randomUUID, timingSafeEqual } from 'node:crypto';
import {
  buildRadarGenerationInput,
  discoverEditorialRadarTopics,
  type DiscoverRadarResult,
  type RadarCandidate,
} from './editorial-radar';
import {
  generateEditorialDraft,
  type EditorialAttemptRecord,
  type EditorialGenerationInput,
  type EditorialGenerationOptions,
} from './editorial-generation';
import { containsRssHeadlineOverlap, type PendingEditorialRecord } from './editorial-draft-service';

export const DAILY_AUTO_PROPOSAL_CAP = 3;
export const DEFAULT_AUTO_PROPOSALS_PER_RUN = 2;

export interface DailyProposalsRepository {
  countTodayAutoProposals(): Promise<number>;
  existingReportKeys(): Promise<Set<string>>;
  recordAttempt(attempt: EditorialAttemptRecord): Promise<void>;
  persistPending(record: PendingEditorialRecord): Promise<{ id: string }>;
}

export interface RunBoundedProposalsOptions {
  maxPerRun?: number;
  discover?: () => Promise<DiscoverRadarResult>;
  generate?: (input: EditorialGenerationInput, options?: EditorialGenerationOptions) => ReturnType<typeof generateEditorialDraft>;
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

function candidateKey(candidate: RadarCandidate): string {
  return `${candidate.sourceUrl}\n${candidate.sha256}`;
}

/** Shared bounded proposal runner used by both the cron job and the manual admin 1-click button. */
export async function runBoundedProposalsGeneration(options: RunBoundedProposalsOptions): Promise<Response> {
  const maxPerRun = Math.min(Math.max(1, options.maxPerRun ?? DEFAULT_AUTO_PROPOSALS_PER_RUN), DAILY_AUTO_PROPOSAL_CAP);
  let repository: DailyProposalsRepository;
  let usedToday = 0;
  let existingKeys = new Set<string>();
  try {
    repository = options.createRepository();
    usedToday = await repository.countTodayAutoProposals();
    if (usedToday >= DAILY_AUTO_PROPOSAL_CAP) {
      return jsonResponse(200, {
        ok: true,
        daily_cap: DAILY_AUTO_PROPOSAL_CAP,
        used_today: usedToday,
        created: 0,
        skipped_reason: 'daily_proposal_cap_reached',
      });
    }
    existingKeys = await repository.existingReportKeys();
  } catch {
    return jsonResponse(503, { error: 'proposal_storage_unavailable' });
  }

  const remaining = Math.min(maxPerRun, DAILY_AUTO_PROPOSAL_CAP - usedToday);
  let discovered: DiscoverRadarResult;
  try {
    discovered = await (options.discover ?? (() => discoverEditorialRadarTopics({ fetcher: options.fetcher })))();
  } catch {
    return jsonResponse(503, { error: 'radar_discovery_unavailable' });
  }

  const eligible = discovered.candidates.filter((candidate) => (
    !existingKeys.has(candidate.sourceUrl) && !existingKeys.has(candidateKey(candidate))
  ));

  const createdIds: string[] = [];
  const origins: Array<{ id: string; origin: 'gdelt' | 'rss'; citedGdelt: boolean }> = [];
  let attempted = 0;
  let skippedOverlap = 0;
  let failed = 0;

  for (const candidate of eligible) {
    if (createdIds.length >= remaining || attempted >= DAILY_AUTO_PROPOSAL_CAP * 2) break;
    attempted += 1;
    try {
      const input = buildRadarGenerationInput(candidate);
      const generated = await (options.generate ?? generateEditorialDraft)(input, {
        fetcher: options.fetcher,
        sleeper: options.sleeper,
        recordAttempt: (attempt) => repository.recordAttempt(attempt),
      });
      if (generated.state !== 'pending' || generated.publication !== 'disabled' || !generated.validation.valid) {
        failed += 1;
        continue;
      }
      if (containsRssHeadlineOverlap(generated.draft, input.radarSignals)) {
        skippedOverlap += 1;
        continue;
      }
      const draft = generated.draft;
      const gdeltSource = input.primaryEvidence.find((item) => item.id === 'gdelt-project' || item.outlet.toLowerCase().includes('gdelt'));
      const saved = await repository.persistPending({
        slug: `propuesta-${randomUUID()}`,
        titulo: draft.title,
        analisis: JSON.stringify({
          report_text: draft.report_text,
          comparison_text: draft.comparison_text,
          changes: draft.changes,
          data_sources: draft.data_sources,
          verified_primary_evidence: input.primaryEvidence,
          discovery_origin: candidate.origin,
          ...(gdeltSource ? { discovery_attribution: { name: gdeltSource.outlet, url: gdeltSource.url } } : {}),
          source_url_key: candidate.sourceUrl,
          figures: draft.figures,
          cited_headlines: [],
          quotes: [],
          outlet_contributions: draft.outlet_contributions,
          accusations: draft.accusations,
        }, null, 2),
        estado: 'pending',
      });
      createdIds.push(saved.id);
      origins.push({ id: saved.id, origin: candidate.origin, citedGdelt: Boolean(gdeltSource) });
      existingKeys.add(candidate.sourceUrl);
    } catch {
      failed += 1;
    }
  }

  return jsonResponse(200, {
    ok: true,
    publication: 'disabled',
    state: 'pending',
    daily_cap: DAILY_AUTO_PROPOSAL_CAP,
    used_today: usedToday + createdIds.length,
    discovered: discovered.stats,
    created: createdIds.length,
    skipped_overlap: skippedOverlap,
    failed,
    items: origins,
  });
}

/**
 * Automated daily bounded proposal generator (2–3 pending drafts/day max).
 * Fails closed on missing auth, disabled gate, or daily cap; never publishes content.
 */
export async function handleDailyProposalsJob(
  request: Request,
  dependencies: DailyProposalsDependencies,
): Promise<Response> {
  if (!authorized(request.headers.get('authorization'), dependencies.cronSecret)) {
    return jsonResponse(401, { error: 'unauthorized' });
  }
  if (!dependencies.enabled) {
    return jsonResponse(404, { error: 'auto_proposals_disabled' });
  }
  return runBoundedProposalsGeneration(dependencies);
}
