import { timingSafeEqual } from 'node:crypto';
import {
  buildDigestEmail,
  isBrevoConfigured,
  sendBrevoCampaign,
  type BrevoDeps,
  type BrevoSendResult,
} from './brevo-newsletter';
import { parsePublishedInforme, type PublishedReport } from './public-reports';

export const NEWSLETTER_CONFIG_KEY = 'newsletter_digest_state';
const MAX_TRACKED_IDS = 60;
const MIN_CRON_SECRET_LENGTH = 16;

export interface NewsletterDigestState {
  lastSentAt: string | null;
  sentInformeIds: string[];
  lastCampaignId: number | null;
}

export interface NewsletterDigestStore {
  getState(): Promise<NewsletterDigestState>;
  saveState(state: NewsletterDigestState): Promise<void>;
  listPublished(limit: number): Promise<PublishedReport[]>;
}

export interface NewsletterDigestJobDeps {
  cronSecret?: string;
  enabled: boolean;
  env?: Record<string, string | undefined>;
  store: NewsletterDigestStore;
  sendCampaign?: (params: { subject: string; htmlContent: string }, deps?: BrevoDeps) => Promise<BrevoSendResult>;
  fetchImpl?: typeof fetch;
  now?: () => Date;
}

export function emptyDigestState(): NewsletterDigestState {
  return { lastSentAt: null, sentInformeIds: [], lastCampaignId: null };
}

export function normalizeDigestState(raw: unknown): NewsletterDigestState {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return emptyDigestState();
  const obj = raw as { lastSentAt?: unknown; sentInformeIds?: unknown; lastCampaignId?: unknown };
  const lastSentAt = typeof obj.lastSentAt === 'string' ? obj.lastSentAt : null;
  const sentInformeIds = Array.isArray(obj.sentInformeIds)
    ? obj.sentInformeIds.filter((id): id is string => typeof id === 'string' && id.length > 0).slice(0, MAX_TRACKED_IDS)
    : [];
  const lastCampaignId = typeof obj.lastCampaignId === 'number' && Number.isFinite(obj.lastCampaignId)
    ? obj.lastCampaignId
    : null;
  return { lastSentAt, sentInformeIds, lastCampaignId };
}

export function selectUnsentReports(
  reports: PublishedReport[],
  state: NewsletterDigestState,
  maxItems = 5,
): PublishedReport[] {
  const sent = new Set(state.sentInformeIds);
  return [...reports]
    .filter((report) => !sent.has(report.id))
    .sort((a, b) => Date.parse(b.publishedAt) - Date.parse(a.publishedAt))
    .slice(0, maxItems);
}

export function mergeSentIds(existing: string[], newlySent: string[]): string[] {
  const merged: string[] = [];
  const seen = new Set<string>();
  for (const id of [...newlySent, ...existing]) {
    if (!id || seen.has(id)) continue;
    seen.add(id);
    merged.push(id);
    if (merged.length >= MAX_TRACKED_IDS) break;
  }
  return merged;
}

function constantTimeMatch(expected: string, actual: string): boolean {
  const a = Buffer.from(expected, 'utf8');
  const b = Buffer.from(actual, 'utf8');
  if (a.length !== b.length) return false;
  return timingSafeEqual(a, b);
}

function json(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: {
      'content-type': 'application/json; charset=utf-8',
      'cache-control': 'no-store, max-age=0',
      'x-content-type-options': 'nosniff',
    },
  });
}

export function createSupabaseNewsletterStore(): NewsletterDigestStore {
  return {
    async getState(): Promise<NewsletterDigestState> {
      const { createAdminSupabaseClient } = await import('./supabase-server');
      const { data, error } = await createAdminSupabaseClient()
        .from('config')
        .select('valor')
        .eq('clave', NEWSLETTER_CONFIG_KEY)
        .maybeSingle();
      if (error || !data) return emptyDigestState();
      return normalizeDigestState((data as { valor?: unknown }).valor);
    },
    async saveState(state: NewsletterDigestState): Promise<void> {
      const { createAdminSupabaseClient } = await import('./supabase-server');
      const { error } = await createAdminSupabaseClient()
        .from('config')
        .upsert(
          {
            clave: NEWSLETTER_CONFIG_KEY,
            valor: state,
            descripcion: 'Estado del último envío automático del newsletter',
            actualizado_en: new Date().toISOString(),
          },
          { onConflict: 'clave' },
        );
      if (error) throw new Error('newsletter_state_save_failed');
    },
    async listPublished(limit: number): Promise<PublishedReport[]> {
      const { createAdminSupabaseClient } = await import('./supabase-server');
      const { data, error } = await createAdminSupabaseClient()
        .from('informes')
        .select('id,slug,titulo,formato,genero,genero_pieza,bajada,analisis,aprobado_por,aprobado_en,publicado_en,creado_en')
        .eq('estado', 'published')
        .order('publicado_en', { ascending: false, nullsFirst: false })
        .limit(limit);
      if (error) throw new Error('newsletter_reports_read_failed');
      return (data ?? []).map((row) => parsePublishedInforme(row as Parameters<typeof parsePublishedInforme>[0]));
    },
  };
}

export async function handleNewsletterDigestJob(
  request: Request,
  deps: NewsletterDigestJobDeps,
): Promise<Response> {
  const secret = deps.cronSecret?.trim() ?? '';
  if (secret.length < MIN_CRON_SECRET_LENGTH) {
    return json({ error: 'cron_not_configured' }, 503);
  }
  const auth = request.headers.get('authorization') ?? '';
  if (!auth.startsWith('Bearer ')) {
    return json({ error: 'unauthorized' }, 401);
  }
  const token = auth.slice(7).trim();
  if (!token || !constantTimeMatch(secret, token)) {
    return json({ error: 'unauthorized' }, 401);
  }

  if (!deps.enabled) {
    return json({ error: 'newsletter_auto_disabled' }, 403);
  }

  const env = deps.env ?? process.env;
  if (!isBrevoConfigured(env)) {
    return json({ error: 'newsletter_not_configured' }, 503);
  }

  try {
    const state = await deps.store.getState();
    const published = await deps.store.listPublished(15);
    const unsent = selectUnsentReports(published, state, 5);
    if (unsent.length === 0) {
      return json({ ok: true, skipped: true, reason: 'no_new_reports', sentCount: 0 });
    }

    const email = buildDigestEmail(unsent, {
      baseUrl: env.NEXT_PUBLIC_SITE_URL,
    });
    const sendFn = deps.sendCampaign ?? sendBrevoCampaign;
    const sent = await sendFn(email, { env, fetchImpl: deps.fetchImpl });
    if (!sent.ok) {
      return json({ ok: false, error: sent.error ?? 'campaign_send_failed' }, 502);
    }

    const nextState: NewsletterDigestState = {
      lastSentAt: (deps.now ? deps.now() : new Date()).toISOString(),
      sentInformeIds: mergeSentIds(state.sentInformeIds, unsent.map((item) => item.id)),
      lastCampaignId: sent.campaignId ?? null,
    };
    await deps.store.saveState(nextState);

    return json({
      ok: true,
      skipped: false,
      sentCount: unsent.length,
      campaignId: sent.campaignId ?? null,
    });
  } catch {
    return json({ ok: false, error: 'newsletter_job_failed' }, 503);
  }
}
