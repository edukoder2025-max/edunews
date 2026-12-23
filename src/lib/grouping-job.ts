import { timingSafeEqual } from 'node:crypto';
import { DEFAULT_GROUPING_LIMIT, groupSimilarHeadlines, type ComparisonGroup, type ComparisonHeadline } from './comparisons';

export const GROUPING_JOB_ROUTE = '/api/jobs/agrupacion';
export const GROUPING_BATCH_LIMIT = DEFAULT_GROUPING_LIMIT;

export interface GroupingJobRepository {
  fetchPublishedHeadlines(limit: number): Promise<ComparisonHeadline[]>;
  fetchGroupedHeadlineIds(): Promise<Set<string>>;
  createOrGetGroup(group: ComparisonGroup): Promise<string>;
  attachHeadlines(groupId: string, headlineIds: string[]): Promise<void>;
}

export interface GroupingJobDependencies {
  cronSecret: string | undefined;
  enabled: boolean;
  createRepository: () => GroupingJobRepository;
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
export async function handleGroupingJob(request: Request, deps: GroupingJobDependencies): Promise<Response> {
  if (request.method !== 'POST' || !authorized(request.headers.get('authorization'), deps.cronSecret)) {
    return jsonResponse(401, { error: 'unauthorized' });
  }
  if (!deps.enabled) return jsonResponse(503, { error: 'grouping_job_disabled' });

  let repository: GroupingJobRepository;
  try { repository = deps.createRepository(); } catch {
    return jsonResponse(503, { error: 'grouping_storage_unavailable' });
  }

  try {
    const [rows, groupedIds] = await Promise.all([
      repository.fetchPublishedHeadlines(GROUPING_BATCH_LIMIT),
      repository.fetchGroupedHeadlineIds(),
    ]);
    const eligible = rows.filter((headline) => !groupedIds.has(headline.id));
    const groups = groupSimilarHeadlines(eligible, { maxItems: GROUPING_BATCH_LIMIT });
    let persisted = 0;
    for (const group of groups) {
      // All writes remain draft. The endpoint never publishes, changes a headline, or calls an AI provider.
      const groupId = await repository.createOrGetGroup(group);
      await repository.attachHeadlines(groupId, group.members.map((member) => member.id));
      persisted += 1;
    }
    return jsonResponse(200, {
      ok: true,
      method: 'tfidf-cosine+jaccard-v1',
      minimum_distinct_sources: 3,
      candidates: eligible.length,
      groups_saved_as_draft: persisted,
    });
  } catch {
    return jsonResponse(503, { error: 'grouping_job_failed' });
  }
}
