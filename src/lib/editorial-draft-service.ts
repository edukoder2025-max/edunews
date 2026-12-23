import { randomUUID } from 'node:crypto';
import { generateEditorialDraft, validateEditorialGenerationInput, EditorialGenerationError, type EditorialAttemptRecorder, type EditorialGenerationInput, type EditorialGenerationOptions } from './editorial-generation';
import type { GeminiTextGenerator } from './gemini';
import type { WeeklyEditorialDraft } from './reglas';

const MAX_BODY_BYTES = 256_000;
export interface PendingEditorialRecord { slug: string; titulo: string; analisis: string; estado: 'pending'; }
export interface EditorialDraftDependencies {
  generate?: (input: EditorialGenerationInput, generatorOrOptions?: GeminiTextGenerator | EditorialGenerationOptions) => ReturnType<typeof generateEditorialDraft>;
  generator?: GeminiTextGenerator;
  fetcher?: typeof fetch;
  sleeper?: (ms: number) => Promise<void>;
  recordAttempt?: EditorialAttemptRecorder;
  persist: (record: PendingEditorialRecord) => Promise<{ id: string }>;
}
function json(status: number, body: unknown): Response {
  return Response.json(body, { status, headers: { 'Cache-Control': 'no-store, max-age=0', 'X-Content-Type-Options': 'nosniff' } });
}
async function readJson(request: Request): Promise<unknown> {
  if (Number(request.headers.get('content-length') ?? 0) > MAX_BODY_BYTES) throw new Error('request_too_large');
  const reader = request.body?.getReader();
  if (!reader) throw new Error('invalid_json');
  const chunks: Uint8Array[] = []; let total = 0;
  while (true) {
    const { done, value } = await reader.read(); if (done) break;
    total += value.byteLength;
    if (total > MAX_BODY_BYTES) { await reader.cancel(); throw new Error('request_too_large'); }
    chunks.push(value);
  }
  const bytes = new Uint8Array(total); let offset = 0;
  for (const chunk of chunks) { bytes.set(chunk, offset); offset += chunk.byteLength; }
  return JSON.parse(new TextDecoder().decode(bytes));
}
function inputShape(value: unknown): value is EditorialGenerationInput {
  return value !== null && typeof value === 'object' && !Array.isArray(value) && 'topic' in value && 'radarSignals' in value && 'primaryEvidence' in value;
}
const STOPWORDS = new Set('a al algo algunas algunos ante antes como con contra cual cuando de del desde donde durante e el ella ellas ello ellos en entre era erais eran eras eres es esa esas ese eso esos esta estaba estaban estado estamos están estar estas este esto estos fue fueron ha había han hasta hay la las le les lo los más me mi mis mucha muchas mucho muchos muy no nos nuestra nuestras nuestro nuestros o os otra otras otro otros para pero por porque que quien se según ser si sin sobre son su sus te tiene tienen toda todas todo todos tu tus un una unas uno unos y ya'.split(' '));
function significantTokens(value: string): string[] {
  return value.normalize('NFKC').toLocaleLowerCase('es').match(/[\p{L}\p{N}]+/gu)?.filter((token) => token.length > 2 && !STOPWORDS.has(token)) ?? [];
}
/** Conservative exact-overlap guard; it cannot detect every semantic paraphrase, so human review remains mandatory. */
export function containsRssHeadlineOverlap(draft: WeeklyEditorialDraft, signals: EditorialGenerationInput['radarSignals']): boolean {
  const prose = [draft.title, draft.report_text, draft.comparison_text, ...draft.changes].map(significantTokens);
  return signals.some(({ title }) => {
    const source = significantTokens(title);
    if (source.length < 4) return false;
    for (let i = 0; i <= source.length - 4; i += 1) {
      const phrase = source.slice(i, i + 4).join(' ');
      if (prose.some((tokens) => tokens.join(' ').includes(phrase))) return true;
    }
    return false;
  });
}

/** Manual, admin-authenticated Preview-only bridge from checked evidence to a durable pending draft. */
export async function handleEditorialDraftGeneration(request: Request, adminEmail: string | null, env: { EDITORIAL_GENERATION_ENABLED?: string; VERCEL_ENV?: string }, dependencies: EditorialDraftDependencies): Promise<Response> {
  if (!adminEmail) return json(401, { error: 'admin_authentication_required' });
  if (request.method !== 'POST') return json(405, { error: 'method_not_allowed' });
  if (!/^application\/json(?:\s*;|$)/i.test(request.headers.get('content-type') ?? '')) return json(415, { error: 'json_content_type_required' });
  const allowedEnv = env.VERCEL_ENV === 'preview' || env.VERCEL_ENV === 'production';
  if (!allowedEnv || env.EDITORIAL_GENERATION_ENABLED !== 'true') return json(404, { error: 'preview_generation_disabled' });
  let raw: unknown;
  try { raw = await readJson(request); }
  catch (error) { const large = error instanceof Error && error.message === 'request_too_large'; return json(large ? 413 : 400, { error: large ? 'request_too_large' : 'invalid_json' }); }
  if (!inputShape(raw)) return json(400, { error: 'invalid_generation_input' });
  let safeInput: EditorialGenerationInput;
  try { safeInput = validateEditorialGenerationInput(raw); }
  catch (error) { return json(400, { error: error instanceof EditorialGenerationError ? error.message : 'invalid_generation_input' }); }
  try {
    const generationTarget = dependencies.generator ?? {
      fetcher: dependencies.fetcher,
      sleeper: dependencies.sleeper,
      recordAttempt: dependencies.recordAttempt,
    };
    const generated = await (dependencies.generate ?? generateEditorialDraft)(safeInput, generationTarget);
    if (generated.state !== 'pending' || generated.publication !== 'disabled' || generated.persistence !== 'none' || !generated.validation.valid) return json(422, { error: 'draft_not_safe_to_queue', review_required: true });
    if (containsRssHeadlineOverlap(generated.draft, raw.radarSignals)) return json(422, { error: 'rss_headline_overlap', review_required: true, persisted: false });
    const draft = generated.draft;
    const gdeltSource = safeInput.primaryEvidence.find((item) => item.id === 'gdelt-project' || item.outlet.toLowerCase().includes('gdelt'));
    const record: PendingEditorialRecord = {
      slug: `revision-${randomUUID()}`,
      titulo: draft.title,
      analisis: JSON.stringify({
        report_text: draft.report_text,
        comparison_text: draft.comparison_text,
        changes: draft.changes,
        data_sources: draft.data_sources,
        verified_primary_evidence: safeInput.primaryEvidence,
        ...(gdeltSource ? { discovery_origin: 'gdelt', discovery_attribution: { name: gdeltSource.outlet, url: gdeltSource.url } } : {}),
        figures: draft.figures,
        cited_headlines: [],
        quotes: [],
        outlet_contributions: draft.outlet_contributions,
        accusations: draft.accusations,
      }, null, 2),
      estado: 'pending',
    };
    const saved = await dependencies.persist(record);
    return json(201, { id: saved.id, title: record.titulo, state: 'pending', review_required: true, publication: 'disabled', persistence: 'supabase', rss_bodies_used: false });
  } catch (error) {
    if (error instanceof EditorialGenerationError) {
      console.error('[editorial-generate] rejected:', error.message);
      return json(422, { error: error.message, review_required: true, persisted: false });
    }
    const safeCode = error instanceof Error
      ? `${error.name}:${error.message.replace(/[^a-zA-Z0-9 _.:-]/g, '').slice(0, 80)}`
      : 'unknown_error';
    console.error('[editorial-generate] unavailable:', safeCode);
    return json(503, { error: 'editorial_draft_generation_unavailable' });
  }
}
