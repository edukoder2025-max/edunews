import { ClickbaitAnalysisSchema, type ClickbaitAnalysis } from '../../schemas/clickbait';

export type GeminiRole = 'GENERADORA' | 'EDITORA';
export type GeminiTextGenerator = (prompt: string, role: GeminiRole) => Promise<string>;
export interface GeminiCallOptions {
  maxAttempts?: number;
  onBeforeAttempt?: (role: GeminiRole, model: string) => Promise<void> | void;
  retryMalformedResponse?: boolean;
  baseDelayMs?: number;
  model?: string;
  models?: readonly string[];
}

export const DEFAULT_GEMINI_MODELS: readonly string[] = [
  'gemini-4-hydrogen',
  'gemini-2.5-flash-lite',
  'gemini-3.8-flash',
  'gemini-3.5-flash-lite',
];
const MAX_ATTEMPTS = 4;
const BASE_DELAY_MS = 350;
const MAX_DELAY_MS = 5_000;
const DAILY_QUOTA = 250;

export class GeminiConfigurationError extends Error {}
export class GeminiQuotaError extends Error {}
export class GeminiResponseError extends Error {}

function apiKey(role: GeminiRole): string {
  const primaryName = role === 'GENERADORA' ? 'GEMINI_GENERADORA_API_KEY' : 'GEMINI_EDITORA_API_KEY';
  const primaryValue = process.env[primaryName]?.trim();
  if (primaryValue) return primaryValue;
  const sharedValue = process.env.GEMINI_GENERADORA_API_KEY?.trim() || process.env.GEMINI_API_KEY?.trim();
  if (sharedValue) return sharedValue;
  throw new GeminiConfigurationError(`Missing ${primaryName}`);
}

function wait(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

function retryable(status: number): boolean {
  return status === 408 || status === 429 || status >= 500;
}

/** Builds an ordered, deduplicated Gemini fallback chain from options/env + active default models. */
export function resolveGeminiModels(options?: Pick<GeminiCallOptions, 'model' | 'models'>): string[] {
  const rawList: string[] = [];
  if (Array.isArray(options?.models) && options.models.length > 0) {
    rawList.push(...options.models);
  } else {
    if (options?.model) rawList.push(options.model);
    if (process.env.GEMINI_MODEL?.trim()) rawList.push(process.env.GEMINI_MODEL.trim());
    const envFallbacks = process.env.GEMINI_FALLBACK_MODELS
      ?.split(',')
      .map((m) => m.trim())
      .filter(Boolean);
    if (envFallbacks?.length) rawList.push(...envFallbacks);
    rawList.push(...DEFAULT_GEMINI_MODELS);
  }
  const seen = new Set<string>();
  const resolved: string[] = [];
  for (const item of rawList) {
    const clean = item.trim();
    if (!clean || !/^[a-zA-Z0-9._-]+$/.test(clean) || seen.has(clean)) continue;
    seen.add(clean);
    resolved.push(clean);
  }
  return resolved.length > 0 ? resolved : [...DEFAULT_GEMINI_MODELS];
}

export function assertGeminiRolesConfigured(roles: readonly GeminiRole[]): void {
  for (const role of roles) apiKey(role);
}

/** Server-only Gemini transport. Key material is used only in the Google API key header. */
export async function callGemini(
  prompt: string,
  role: GeminiRole,
  fetcher: typeof fetch = fetch,
  sleeper: (ms: number) => Promise<void> = wait,
  options?: GeminiCallOptions,
): Promise<string> {
  const key = apiKey(role);
  const models = resolveGeminiModels(options);
  const maxAttempts = options?.maxAttempts ?? MAX_ATTEMPTS;
  const retryMalformedResponse = options?.retryMalformedResponse ?? true;
  const baseDelayMs = options?.baseDelayMs ?? BASE_DELAY_MS;
  let lastError: Error = new GeminiResponseError('Gemini request failed');
  let retryAfterMs = 0;
  let immediateModelSwitch = false;
  for (let attempt = 0; attempt < maxAttempts; attempt += 1) {
    retryAfterMs = 0;
    immediateModelSwitch = false;
    const modelIdx = Math.min(attempt, models.length - 1);
    const activeModel = models[modelIdx]!;
    await options?.onBeforeAttempt?.(role, activeModel);
    try {
      const response = await fetcher(`https://generativelanguage.googleapis.com/v1beta/models/${activeModel}:generateContent`, {
        method: 'POST',
        cache: 'no-store',
        signal: AbortSignal.timeout(20_000),
        headers: { 'Content-Type': 'application/json', 'x-goog-api-key': key },
        body: JSON.stringify({
          contents: [{ role: 'user', parts: [{ text: prompt }] }],
          generationConfig: { responseMimeType: 'application/json', temperature: 0.1 },
        }),
      });
      if (response.ok) {
        let data: unknown;
        try { data = await response.json(); } catch { throw new GeminiResponseError('Gemini returned invalid JSON'); }
        if (!data || typeof data !== 'object' || !('candidates' in data)) throw new GeminiResponseError('Gemini returned no candidate');
        const candidates = (data as { candidates?: Array<{ content?: { parts?: Array<{ text?: unknown }> } }> }).candidates;
        const text = candidates?.[0]?.content?.parts?.map((part) => typeof part.text === 'string' ? part.text : '').join('');
        if (!text) throw new GeminiResponseError('Gemini returned empty text');
        return text;
      }
      const retryAfterSec = Number(response.headers.get('retry-after') ?? '');
      if (Number.isFinite(retryAfterSec) && retryAfterSec > 0) {
        retryAfterMs = Math.min(Math.round(retryAfterSec * 1000), MAX_DELAY_MS);
      }
      lastError = new GeminiResponseError(`Gemini returned HTTP ${response.status} (modelo ${activeModel})`);
      const hasFallbackModel = modelIdx + 1 < models.length;
      if (response.status === 404 && hasFallbackModel) {
        immediateModelSwitch = true;
      } else if (!retryable(response.status)) {
        break;
      }
    } catch (error) {
      lastError = error instanceof Error ? error : new GeminiResponseError('Gemini request failed');
      if (error instanceof GeminiConfigurationError) throw error;
      if (!retryMalformedResponse && error instanceof GeminiResponseError) throw error;
      if (attempt === maxAttempts - 1) break;
    }
    if (attempt < maxAttempts - 1) {
      if (immediateModelSwitch) continue;
      const expDelay = Math.min(baseDelayMs * (2 ** attempt), MAX_DELAY_MS);
      await sleeper(Math.max(expDelay, retryAfterMs));
    }
  }
  throw lastError;
}

export function parseGeminiAnalysis(raw: string): ClickbaitAnalysis {
  let decoded: unknown;
  try { decoded = JSON.parse(raw); } catch { throw new GeminiResponseError('Gemini response was not valid JSON'); }
  const parsed = ClickbaitAnalysisSchema.safeParse(decoded);
  if (!parsed.success) throw new GeminiResponseError('Gemini response did not match the clickbait schema');
  return parsed.data;
}

export interface UsageLedger {
  countToday(service: string): Promise<number>;
  record(service: string, route: string, calls: number): Promise<void>;
}

export interface ClickbaitAnalyzer {
  analyze(headline: { title: string; sourceUrl: string }): Promise<ClickbaitAnalysis>;
}

/** Quota check and ledger are injected so tests can use memory only. Never permits a missing ledger. */
export function createClickbaitAnalyzer(options: {
  ledger: UsageLedger;
  generator?: GeminiTextGenerator;
  fetcher?: typeof fetch;
  sleeper?: (ms: number) => Promise<void>;
  dailyQuota?: number;
}): ClickbaitAnalyzer {
  const quota = options.dailyQuota ?? DAILY_QUOTA;
  const invoke = async (prompt: string, role: GeminiRole): Promise<string> => {
    if (options.generator) {
      try { return await options.generator(prompt, role); }
      finally { await options.ledger.record('gemini', '/api/jobs/clickbait', 1); }
    }
    return callGemini(prompt, role, options.fetcher, options.sleeper, {
      onBeforeAttempt: async () => { await options.ledger.record('gemini', '/api/jobs/clickbait', 1); },
    });
  };
  return {
    async analyze(headline) {
      const used = await options.ledger.countToday('gemini');
      if (used + 2 > quota) throw new GeminiQuotaError('Daily Gemini quota reached');
      const prompt = [
        'Analiza el titular exacto y devuelve JSON con cinco criterios, sin texto adicional.',
        `URL de origen (solo referencia, no visitar): ${headline.sourceUrl}`,
        `Titular exacto: ${JSON.stringify(headline.title)}`,
      ].join('\n');
      // EDITORA is a second validation pass using its distinct server-side key; it receives no article body.
      const draftRaw = await invoke(prompt, 'GENERADORA');
      const draft = parseGeminiAnalysis(draftRaw);
      const editPrompt = [
        'Revisa este análisis exclusivamente frente al titular exacto. Mantén prudencia, no añadas hechos ni texto del artículo. Devuelve el mismo JSON estricto.',
        `Titular exacto: ${JSON.stringify(headline.title)}`,
        `Análisis para validar: ${JSON.stringify(draft)}`,
      ].join('\n');
      const finalRaw = await invoke(editPrompt, 'EDITORA');
      return parseGeminiAnalysis(finalRaw);
    },
  };
}

export const CLICKBAIT_DAILY_QUOTA = DAILY_QUOTA;
