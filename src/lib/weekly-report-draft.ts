import { timingSafeEqual } from 'node:crypto';
import type { WeeklyEditorialDraft } from './reglas';
import { reviewEditorialDraft } from './editora';

const MAX_REQUEST_BYTES = 256_000;

function response(status: number, body: unknown): Response {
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

function isRecord(value: unknown): value is Record<string, unknown> {
  return Boolean(value) && typeof value === 'object' && !Array.isArray(value);
}

function isDraftShape(value: unknown): value is WeeklyEditorialDraft {
  if (!isRecord(value)) return false;
  const draft = value;
  const arrays = ['changes', 'data_sources', 'figures', 'cited_headlines', 'quotes', 'outlet_contributions', 'accusations'];
  if (typeof draft.title !== 'string' || typeof draft.report_text !== 'string' || typeof draft.comparison_text !== 'string' ||
      arrays.some((key) => !Array.isArray(draft[key]))) return false;
  if (!(draft.changes as unknown[]).every((item) => typeof item === 'string')) return false;
  if (!(draft.data_sources as unknown[]).every((item) => isRecord(item) && typeof item.id === 'string' && typeof item.outlet === 'string' && typeof item.source_url === 'string')) return false;
  if (!(draft.figures as unknown[]).every((item) => isRecord(item) && typeof item.value === 'number' && typeof item.label === 'string' && typeof item.data_source_id === 'string')) return false;
  if (!(draft.cited_headlines as unknown[]).every((item) => isRecord(item) && typeof item.headline === 'string' && typeof item.source_url === 'string' && typeof item.data_source_id === 'string')) return false;
  if (!(draft.quotes as unknown[]).every((item) => isRecord(item) && typeof item.text === 'string' && typeof item.source_url === 'string' && typeof item.data_source_id === 'string')) return false;
  if (!(draft.outlet_contributions as unknown[]).every((item) => isRecord(item) && typeof item.outlet === 'string' && typeof item.attributed_words === 'number' &&
      Array.isArray(item.data_source_ids) && item.data_source_ids.every((id) => typeof id === 'string') &&
      (item.justification === undefined || typeof item.justification === 'string') &&
      (item.justification_data_source_ids === undefined || Array.isArray(item.justification_data_source_ids) && item.justification_data_source_ids.every((id) => typeof id === 'string')))) return false;
  return (draft.accusations as unknown[]).every((item) => isRecord(item) && typeof item.claim === 'string' && Array.isArray(item.data_source_ids) && item.data_source_ids.every((id) => typeof id === 'string'));
}

/** Stateless draft-only endpoint: validates submitted material and returns it without side effects. */
export async function handleWeeklyReportDraft(request: Request, secret: string | undefined): Promise<Response> {
  if (!authorized(request.headers.get('authorization'), secret)) return response(401, { error: 'unauthorized' });
  if (request.method !== 'POST') return response(405, { error: 'method_not_allowed' });
  if (!/^application\/json(?:\s*;|$)/i.test(request.headers.get('content-type') ?? '')) {
    return response(415, { error: 'json_content_type_required' });
  }
  const contentLength = Number(request.headers.get('content-length') ?? 0);
  if (contentLength > MAX_REQUEST_BYTES) return response(413, { error: 'request_too_large' });

  let payload: unknown;
  try {
    const reader = request.body?.getReader();
    if (!reader) return response(400, { error: 'invalid_json' });
    const chunks: Uint8Array[] = [];
    let totalBytes = 0;
    while (true) {
      const { done, value } = await reader.read();
      if (done) break;
      totalBytes += value.byteLength;
      if (totalBytes > MAX_REQUEST_BYTES) {
        await reader.cancel();
        return response(413, { error: 'request_too_large' });
      }
      chunks.push(value);
    }
    const bytes = new Uint8Array(totalBytes);
    let offset = 0;
    for (const chunk of chunks) { bytes.set(chunk, offset); offset += chunk.byteLength; }
    payload = JSON.parse(new TextDecoder().decode(bytes));
  } catch {
    return response(400, { error: 'invalid_json' });
  }
  if (!isDraftShape(payload)) return response(400, { error: 'invalid_report_draft_shape' });

  // No RSS, model, database, storage, or publishing integrations are called here.
  // The only default editor is deterministic and mock-only; all output remains human-gated.
  const decision = await reviewEditorialDraft(payload);
  return response(200, {
    state: decision.state,
    publication: 'disabled',
    persistence: 'none',
    report: decision.draft,
    validation: decision.validation,
    editorial_review: decision.review,
    correction_cycles: decision.correction_cycles,
    review_required: true,
  });
}

