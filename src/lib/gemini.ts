import { createHash } from 'node:crypto';
import { ClickbaitAnalysisSchema, type ClickbaitAnalysis } from '../../schemas/clickbait';

export type GeminiRole = 'GENERADORA' | 'EDITORA';
export type GeminiTextGenerator = (prompt: string, role: GeminiRole) => Promise<string>;
export interface GeminiCallOptions {
  maxAttempts?: number;
  onBeforeAttempt?: (role: GeminiRole, model: string) => Promise<void> | void;
  retryMalformedResponse?: boolean;
  baseDelayMs?: number;
  timeoutMs?: number;
  model?: string;
  models?: readonly string[];
  enableModelDiscovery?: boolean;
  useCooldowns?: boolean;
  keySlot?: number;
}

export const DEFAULT_GEMINI_MODELS: readonly string[] = [
  'gemini-2.5-flash',
  'gemini-3.5-flash-lite',
  'gemini-3.6-flash',
  'gemini-3.8-flash',
  'gemini-2.5-flash-lite',
];
const MAX_ATTEMPTS = 4;
const BASE_DELAY_MS = 350;
const MAX_DELAY_MS = 5_000;
const DAILY_QUOTA = 250;
const MODEL_CACHE_TTL_MS = 15 * 60 * 1000;
const MODEL_COOLDOWN_MS = 3 * 60 * 1000;
const DISALLOWED_MODEL_PATTERN = /(embedding|imagen|veo|tts|audio|(?:^|-)live(?:-|$)|aqa|bisect|robotics|computer-use|image|customtools|deep-research|cyber)/i;
const discoveredModelsCache = new Map<string, { expiresAt: number; models: string[] }>();
const transientModelCooldowns = new Map<string, number>();

export class GeminiConfigurationError extends Error {}
export class GeminiQuotaError extends Error {}
export class GeminiResponseError extends Error {}

function parseEnvKeyList(raw: string | undefined): string[] {
  return (raw ?? '')
    .split(/[\r\n,;]+/)
    .map((entry) => entry.trim())
    .filter(Boolean);
}

/** Returns primary role API key plus any distinct backup API keys configured in env (supports numbered 1..8 and list slots). */
export function resolveGeminiKeyPool(role: GeminiRole): string[] {
  const primaryName = role === 'GENERADORA' ? 'GEMINI_GENERADORA_API_KEY' : 'GEMINI_EDITORA_API_KEY';
  const primaryValue = process.env[primaryName]?.trim();
  const numberedBackupKeys: Array<string | undefined> = [];
  for (let i = 1; i <= 8; i += 1) {
    numberedBackupKeys.push(process.env[`GEMINI_BACKUP_API_KEY_${i}`]?.trim());
    numberedBackupKeys.push(process.env[`GEMINI_API_KEY_${i}`]?.trim());
  }
  const candidates = [
    primaryValue,
    ...(!primaryValue && role === 'EDITORA' ? [process.env.GEMINI_GENERADORA_API_KEY?.trim()] : []),
    ...parseEnvKeyList(process.env.GEMINI_BACKUP_API_KEYS),
    ...numberedBackupKeys,
    process.env.GEMINI_API_KEY?.trim(),
    process.env.GEMINI_BACKUP_API_KEY?.trim(),
    process.env.GEMINI_FALLBACK_API_KEY?.trim(),
    process.env.GEMINI_SECONDARY_API_KEY?.trim(),
    process.env.GOOGLE_GENERATIVE_AI_API_KEY?.trim(),
    process.env.GOOGLE_API_KEY?.trim(),
  ];
  const unique: string[] = [];
  const seen = new Set<string>();
  for (const val of candidates) {
    if (!val || seen.has(val)) continue;
    seen.add(val);
    unique.push(val);
  }
  if (unique.length === 0) throw new GeminiConfigurationError(`Missing ${primaryName}`);
  return unique;
}

/** Non-secret count of distinct configured API key slots for the requested role. */
export function getGeminiKeySlotCount(role: GeminiRole = 'GENERADORA'): number {
  try {
    return resolveGeminiKeyPool(role).length;
  } catch {
    return 0;
  }
}

function apiKey(role: GeminiRole): string {
  return resolveGeminiKeyPool(role)[0]!;
}

function wait(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

function retryable(status: number): boolean {
  return status === 408 || status === 429 || status >= 500;
}

function keyHash(key: string): string {
  return createHash('sha256').update(key, 'utf8').digest('hex').slice(0, 16);
}

function rankDiscoveredModel(modelId: string): number {
  const lower = modelId.toLowerCase();
  if (!lower.startsWith('gemini-')) return 900;
  if (DISALLOWED_MODEL_PATTERN.test(lower)) {
    return 1000;
  }
  let score = 100;
  if (lower.includes('flash')) score -= 40;
  if (lower.includes('lite')) score += 12;
  if (/\bpro\b|-pro/i.test(lower)) score += 60;
  if (lower.includes('-latest')) score += 45;
  if (lower.includes('-exp') || lower.includes('preview')) score += 18;
  if (/-\d{3}$/.test(lower) || /-\d{2}-\d{2}/.test(lower)) score += 20;
  const verMatch = /gemini-(\d+(?:\.\d+)?)/.exec(lower);
  if (verMatch?.[1]) {
    const ver = Number(verMatch[1]);
    score -= Math.round(ver * 10);
    if (ver < 3) score += 12;
  }
  return score;
}

/** Queries Google's GET /v1beta/models metadata endpoint once (cached 15m) to find live generateContent models for this key. */
export async function discoverLiveGeminiModels(
  key: string,
  fetcher: typeof fetch = fetch,
): Promise<string[]> {
  const cacheId = keyHash(key);
  const cached = discoveredModelsCache.get(cacheId);
  if (cached && cached.expiresAt > Date.now()) {
    return cached.models;
  }
  try {
    const response = await fetcher('https://generativelanguage.googleapis.com/v1beta/models?pageSize=100', {
      method: 'GET',
      cache: 'no-store',
      signal: AbortSignal.timeout(3_500),
      headers: { 'x-goog-api-key': key },
    });
    if (!response.ok) return [];
    const data = (await response.json()) as {
      models?: Array<{ name?: unknown; supportedGenerationMethods?: unknown }>;
    };
    const entries = Array.isArray(data?.models) ? data.models : [];
    const candidates = entries
      .filter((entry) => (
        typeof entry?.name === 'string'
        && Array.isArray(entry.supportedGenerationMethods)
        && entry.supportedGenerationMethods.includes('generateContent')
      ))
      .map((entry) => String(entry.name).replace(/^models\//, '').trim())
      .filter((name) => (
        /^[a-zA-Z0-9._-]+$/.test(name)
        && name.toLowerCase().startsWith('gemini-')
        && !DISALLOWED_MODEL_PATTERN.test(name)
      ))
      .sort((a, b) => rankDiscoveredModel(a) - rankDiscoveredModel(b));

    const unique = Array.from(new Set(candidates)).slice(0, 8);
    if (unique.length > 0) {
      discoveredModelsCache.set(cacheId, {
        expiresAt: Date.now() + MODEL_CACHE_TTL_MS,
        models: unique,
      });
    }
    return unique;
  } catch {
    return [];
  }
}

/** Pre-warms live Gemini model discovery cache for the given role (used in parallel before calling generateContent). */
export async function warmGeminiModelCache(role: GeminiRole, fetcher: typeof fetch = fetch): Promise<string[]> {
  try {
    const keys = resolveGeminiKeyPool(role);
    for (const candidateKey of keys) {
      const models = await discoverLiveGeminiModels(candidateKey, fetcher);
      if (models.length > 0) {
        if (candidateKey !== keys[0]) {
          discoveredModelsCache.set(keyHash(keys[0]!), {
            expiresAt: Date.now() + MODEL_CACHE_TTL_MS,
            models,
          });
        }
        return models;
      }
    }
    return [];
  } catch {
    return [];
  }
}

function cooldownKey(key: string, model: string): string {
  return `${keyHash(key)}:${model}`;
}

function deprioritizeCooledModels(models: string[], key: string, useCooldowns: boolean): string[] {
  if (!useCooldowns || transientModelCooldowns.size === 0) return models;
  const now = Date.now();
  const ready: string[] = [];
  const cooling: string[] = [];
  for (const model of models) {
    const ck = cooldownKey(key, model);
    const until = transientModelCooldowns.get(ck);
    if (until !== undefined && until > now) {
      cooling.push(model);
    } else {
      if (until !== undefined) transientModelCooldowns.delete(ck);
      ready.push(model);
    }
  }
  return [...ready, ...cooling];
}

/** Builds an ordered, deduplicated Gemini fallback chain from options, env, cached live models, and defaults. */
export function resolveGeminiModels(
  options?: Pick<GeminiCallOptions, 'model' | 'models'>,
  discoveredOverride?: readonly string[],
): string[] {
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
    if (discoveredOverride?.length) rawList.push(...discoveredOverride);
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

/** Validates that every required Gemini role has a configured server API key. */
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
  const allKeys = resolveGeminiKeyPool(role);
  const hasPinnedSlot = typeof options?.keySlot === 'number' && Number.isInteger(options.keySlot);
  if (hasPinnedSlot && (options.keySlot! < 0 || options.keySlot! >= allKeys.length)) {
    throw new GeminiConfigurationError(`Invalid Gemini key slot (${options.keySlot})`);
  }
  const keys = hasPinnedSlot ? [allKeys[options.keySlot!]!] : allKeys;
  const maxAttempts = options?.maxAttempts ?? MAX_ATTEMPTS;
  const retryMalformedResponse = options?.retryMalformedResponse ?? true;
  const baseDelayMs = options?.baseDelayMs ?? BASE_DELAY_MS;
  const timeoutMs = options?.timeoutMs ?? 20_000;
  const allowDiscovery = options?.enableModelDiscovery ?? (fetcher === fetch);
  const useCooldowns = options?.useCooldowns ?? (fetcher === fetch);

  const cachedEntry = keys
    .map((k) => discoveredModelsCache.get(keyHash(k)))
    .find((entry) => entry && entry.expiresAt > Date.now());
  const initialDiscovered = cachedEntry ? cachedEntry.models : [];
  let models = deprioritizeCooledModels(resolveGeminiModels(options, initialDiscovered), keys[0]!, useCooldowns);
  const failedModels = new Set<string>();
  const failedKeys = new Set<string>();
  const attemptedModels: string[] = [];

  let lastError: Error = new GeminiResponseError('Gemini request failed');
  let retryAfterMs = 0;
  let immediateModelSwitch = false;
  for (let attempt = 0; attempt < maxAttempts; attempt += 1) {
    retryAfterMs = 0;
    immediateModelSwitch = false;
    const keyIdx = keys.findIndex((k) => !failedKeys.has(k));
    const activeKey = keys[keyIdx >= 0 ? keyIdx : Math.min(attempt, keys.length - 1)]!;
    const rankedForActiveKey = deprioritizeCooledModels(models, activeKey, useCooldowns && !hasPinnedSlot);
    const candidateIdx = rankedForActiveKey.findIndex((m) => !failedModels.has(m));
    const modelIdx = candidateIdx >= 0 ? candidateIdx : Math.min(attempt, rankedForActiveKey.length - 1);
    const activeModel = rankedForActiveKey[modelIdx]!;
    attemptedModels.push(activeModel);
    await options?.onBeforeAttempt?.(role, activeModel);

    const generationConfig: Record<string, unknown> = {
      responseMimeType: 'application/json',
      temperature: 0.1,
    };
    if (/^gemini-2\.5-flash(?!-lite)/i.test(activeModel)) {
      generationConfig.thinkingConfig = { thinkingBudget: 512 };
    } else if (/^gemini-3(?:\.\d+)?-flash(?!-lite)/i.test(activeModel)) {
      generationConfig.thinkingConfig = { thinkingLevel: 'low' };
    }

    try {
      const response = await fetcher(`https://generativelanguage.googleapis.com/v1beta/models/${activeModel}:generateContent`, {
        method: 'POST',
        cache: 'no-store',
        signal: AbortSignal.timeout(timeoutMs),
        headers: { 'Content-Type': 'application/json', 'x-goog-api-key': activeKey },
        body: JSON.stringify({
          contents: [{ role: 'user', parts: [{ text: prompt }] }],
          generationConfig,
        }),
      });
      if (response.ok) {
        transientModelCooldowns.delete(cooldownKey(activeKey, activeModel));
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
      let upstreamReason = '';
      try {
        const errPayload = (await response.json()) as { error?: { message?: unknown } };
        if (typeof errPayload?.error?.message === 'string') {
          upstreamReason = errPayload.error.message
            .replace(/AIza[A-Za-z0-9_-]{10,}/g, '[redacted]')
            .replace(/[^\p{L}\p{N} _.,:;()/-]/gu, '')
            .replace(/\s+/g, ' ')
            .trim()
            .slice(0, 120);
        }
      } catch {
        // Upstream error body may not be JSON; ignore cleanly.
      }
      const triedLabel = Array.from(new Set(attemptedModels)).join(', ');
      const reasonSuffix = upstreamReason ? `: ${upstreamReason}` : '';
      lastError = new GeminiResponseError(`Gemini returned HTTP ${response.status} (modelos ${triedLabel})${reasonSuffix}`);
      failedModels.add(activeModel);
      if (useCooldowns && (response.status === 404 || response.status === 408 || response.status === 429 || response.status >= 500)) {
        transientModelCooldowns.set(cooldownKey(activeKey, activeModel), Date.now() + MODEL_COOLDOWN_MS);
      }
      if (
        response.status === 401
        || response.status === 403
        || response.status === 429
        || (keys.length > 1 && (response.status === 408 || response.status >= 500))
      ) {
        failedKeys.add(activeKey);
      }

      const nextKey = keys.find((k) => !failedKeys.has(k));
      if (attempt < maxAttempts - 1 && allowDiscovery && (response.status === 404 || response.status === 503 || response.status === 429)) {
        const discoveryKey = nextKey ?? activeKey;
        const liveModels = await discoverLiveGeminiModels(discoveryKey, fetcher);
        if (liveModels.length > 0) {
          models = resolveGeminiModels(options, liveModels);
        }
      }

      const hasFallbackModel = rankedForActiveKey.some((m) => !failedModels.has(m)) || modelIdx + 1 < rankedForActiveKey.length;
      if ((response.status === 404 && hasFallbackModel) || ((response.status === 401 || response.status === 403) && Boolean(nextKey))) {
        immediateModelSwitch = true;
      } else if (!retryable(response.status)) {
        break;
      }
    } catch (error) {
      lastError = error instanceof Error ? error : new GeminiResponseError('Gemini request failed');
      if (error instanceof GeminiConfigurationError) throw error;
      if (!retryMalformedResponse && error instanceof GeminiResponseError) throw error;
      failedModels.add(activeModel);
      if (useCooldowns) transientModelCooldowns.set(cooldownKey(activeKey, activeModel), Date.now() + MODEL_COOLDOWN_MS);
      if (keys.length > 1) failedKeys.add(activeKey);
      if (attempt < maxAttempts - 1 && allowDiscovery) {
        const nextKey = keys.find((k) => !failedKeys.has(k)) ?? activeKey;
        const liveModels = await discoverLiveGeminiModels(nextKey, fetcher);
        if (liveModels.length > 0) {
          models = resolveGeminiModels(options, liveModels);
        }
      }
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
