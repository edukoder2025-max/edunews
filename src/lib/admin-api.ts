import { requireAdmin } from './admin-auth';
import type { SupabaseRuntimeProbeResult } from './admin-data';
import { isBrevoConfigured } from './brevo-newsletter';
import { normalizeTablaContrasteRow, type TablaContrasteFila } from './editorial-schemas';
import { isGoogleDonationsConfigured } from './google-donations';
import { isGoogleSearchConsoleConfigured } from './google-search-console';

function json(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { 'content-type': 'application/json; charset=utf-8', 'cache-control': 'no-store, max-age=0', 'x-content-type-options': 'nosniff' },
  });
}

function denied(): Response {
  return json({ error: 'admin_authentication_required' }, 401);
}

export async function getQueue(request: Request): Promise<Response> {
  const actor = await requireAdmin(request);
  if (!actor) return denied();
  try {
    const { listEditorialQueue } = await import('./admin-data');
    const { items, audit, concentration } = await listEditorialQueue();
    return json({ mode: 'supabase-preview', items, audit, concentration, publicationEnabled: false });
  } catch {
    return json({ error: 'editorial_queue_unavailable' }, 503);
  }
}

export async function getItem(request: Request, id: string): Promise<Response> {
  const actor = await requireAdmin(request);
  if (!actor) return denied();
  try {
    const { getEditorialItem } = await import('./admin-data');
    const item = await getEditorialItem(id);
    return item ? json({ mode: 'supabase-preview', item }) : json({ error: 'not_found' }, 404);
  } catch {
    return json({ error: 'editorial_item_unavailable' }, 503);
  }
}

export async function reviewItem(request: Request, id: string, decision: 'approve' | 'reject'): Promise<Response> {
  const actor = await requireAdmin(request);
  if (!actor) return denied();
  let input: unknown;
  try { input = await request.json(); } catch { return json({ error: 'invalid_json' }, 400); }
  if (!input || typeof input !== 'object' || Array.isArray(input)) return json({ error: 'invalid_body' }, 400);
  const note = (input as { note?: unknown }).note;
  if (note !== undefined && (typeof note !== 'string' || note.length > 4000)) return json({ error: 'invalid_note' }, 400);
  try {
    const { decideEditorialItem } = await import('./admin-data');
    const result = await decideEditorialItem(id, decision, actor, typeof note === 'string' && note.trim() ? note.trim() : null);
    if (!result) return json({ error: 'item_not_pending_or_missing' }, 409);
    return json({ mode: 'supabase-preview', item: result.item, audit: result.audit, publicationExecuted: false }, 201);
  } catch {
    return json({ error: 'editorial_decision_failed' }, 503);
  }
}

export async function updateItem(request: Request, id: string): Promise<Response> {
  const actor = await requireAdmin(request);
  if (!actor) return denied();
  let input: unknown;
  try { input = await request.json(); } catch { return json({ error: 'invalid_json' }, 400); }
  if (!input || typeof input !== 'object' || Array.isArray(input)) return json({ error: 'invalid_body' }, 400);

  const body = input as {
    titulo?: unknown;
    bajada?: unknown;
    parrafos?: unknown;
    title?: unknown;
    reportText?: unknown;
    comparisonText?: unknown;
  };

  let changes:
    | { titulo: string; bajada: string; parrafos: string[]; tabla_contraste?: TablaContrasteFila[] }
    | { title: string; reportText: string; comparisonText: string };

  if ('parrafos' in body) {
    if (typeof body.titulo !== 'string' || !body.titulo.trim() || body.titulo.trim().length > 90) {
      return json({ error: 'invalid_title' }, 400);
    }
    if (typeof body.bajada !== 'string' || !body.bajada.trim() || body.bajada.trim().length > 600) {
      return json({ error: 'invalid_bajada' }, 400);
    }
    if (
      !Array.isArray(body.parrafos)
      || body.parrafos.length < 1
      || body.parrafos.length > 12
      || !body.parrafos.every((p) => typeof p === 'string' && p.trim().length > 0 && p.length <= 5000)
    ) {
      return json({ error: 'invalid_parrafos' }, 400);
    }
    let cleanTabla: TablaContrasteFila[] | undefined;
    if ('tabla_contraste' in body && body.tabla_contraste !== undefined) {
      if (!Array.isArray(body.tabla_contraste) || body.tabla_contraste.length > 5) {
        return json({ error: 'invalid_tabla_contraste' }, 400);
      }
      const normalized = body.tabla_contraste.map((row) => normalizeTablaContrasteRow(row));
      if (normalized.some((r) => r === null)) {
        return json({ error: 'invalid_tabla_contraste' }, 400);
      }
      cleanTabla = normalized.filter((r): r is TablaContrasteFila => r !== null);
    }
    changes = {
      titulo: body.titulo,
      bajada: body.bajada,
      parrafos: body.parrafos as string[],
      ...(cleanTabla !== undefined ? { tabla_contraste: cleanTabla } : {}),
    };
  } else {
    const { title, reportText, comparisonText } = body;
    if (typeof title !== 'string' || !title.trim() || title.trim().length > 240) return json({ error: 'invalid_title' }, 400);
    if (typeof reportText !== 'string' || reportText.trim().length < 20 || reportText.trim().length > 25_000) return json({ error: 'invalid_report_text' }, 400);
    if (typeof comparisonText !== 'string' || comparisonText.trim().length > 4000) return json({ error: 'invalid_comparison_text' }, 400);
    changes = { title, reportText, comparisonText };
  }

  try {
    const { updateEditorialInforme } = await import('./admin-data');
    const result = await updateEditorialInforme(id, changes);
    if (!result) return json({ error: 'not_found' }, 404);
    if ('conflict' in result) return json({ error: 'item_not_editable' }, 409);
    return json({ mode: 'supabase-preview', item: result.item });
  } catch {
    return json({ error: 'editorial_update_failed' }, 503);
  }
}

export async function publishItem(request: Request, id: string): Promise<Response> {
  const actor = await requireAdmin(request);
  if (!actor) return denied();
  let note: string | null = null;
  try {
    const text = await request.text();
    if (text.trim()) {
      const parsed = JSON.parse(text) as { note?: unknown };
      if (parsed.note !== undefined) {
        if (typeof parsed.note !== 'string' || parsed.note.length > 4000) return json({ error: 'invalid_note' }, 400);
        note = parsed.note.trim() || null;
      }
    }
  } catch { return json({ error: 'invalid_json' }, 400); }
  try {
    const { publishEditorialInforme } = await import('./admin-data');
    const result = await publishEditorialInforme(id, actor, note);
    if (!result) return json({ error: 'not_found' }, 404);
    if ('validationErrors' in result) {
      return json({ error: 'editorial_validation_failed', errores: result.validationErrors }, 422);
    }
    if ('conflict' in result) return json({ error: 'item_not_publishable' }, 409);
    return json({ mode: 'supabase-preview', item: result.item, audit: result.audit, publicationExecuted: true, publishedUrl: result.publishedUrl }, 201);
  } catch {
    return json({ error: 'editorial_publish_failed' }, 503);
  }
}

export async function unpublishItem(request: Request, id: string): Promise<Response> {
  const actor = await requireAdmin(request);
  if (!actor) return denied();
  let reason: string | null = null;
  try {
    const text = await request.text();
    if (text.trim()) {
      const parsed = JSON.parse(text) as { reason?: unknown; note?: unknown };
      const rawReason = parsed.reason ?? parsed.note;
      if (rawReason !== undefined) {
        if (typeof rawReason !== 'string' || rawReason.length > 4000) return json({ error: 'invalid_reason' }, 400);
        reason = rawReason.trim() || null;
      }
    }
  } catch { return json({ error: 'invalid_json' }, 400); }
  try {
    const { unpublishEditorialInforme } = await import('./admin-data');
    const result = await unpublishEditorialInforme(id, actor, reason);
    if (!result) return json({ error: 'not_found' }, 404);
    if ('conflict' in result) return json({ error: 'item_not_published' }, 409);
    return json({ mode: 'supabase-preview', item: result.item, publicationExecuted: false });
  } catch {
    return json({ error: 'editorial_unpublish_failed' }, 503);
  }
}

const ADMIN_RUNTIME_SECRET_NAMES = ['SUPABASE_ANON_KEY', 'SUPABASE_SERVICE_ROLE_KEY', 'ADMIN_EMAIL'] as const;

/** Presence check only. Never returns secret values. Gemini keys stay outside this flag. */
export function adminSecretsConfigured(env: Record<string, string | undefined> = process.env): boolean {
  const filled = (name: string) => {
    const value = env[name];
    return typeof value === 'string' && value.trim().length > 0;
  };
  if (!filled('SUPABASE_URL') || !ADMIN_RUNTIME_SECRET_NAMES.every(filled)) return false;
  try { return new URL(String(env.SUPABASE_URL).trim()).protocol === 'https:'; }
  catch { return false; }
}

export type SettingsPersistenceState = 'not_verified_at_runtime' | 'verified_at_runtime' | 'runtime_check_failed';

/**
 * Settings payload derived from local presence checks and, when available, an actual
 * read-only runtime probe against Supabase. Never guesses connectivity from env presence alone.
 */
export function adminSettingsPayload(
  env: Record<string, string | undefined> = process.env,
  probe?: SupabaseRuntimeProbeResult,
) {
  const configured = adminSecretsConfigured(env);
  let persistence: SettingsPersistenceState = 'not_verified_at_runtime';
  if (probe?.checked) {
    persistence = probe.ok ? 'verified_at_runtime' : 'runtime_check_failed';
  }
  return {
    mode: 'supabase-preview',
    authentication: 'supabase_verified_jwt_exact_admin',
    persistence,
    publicationEnabled: false,
    rssIngestionEnabled: false,
    pushEnabled: false,
    secretsConfigured: configured,
    newsletterConfigured: isBrevoConfigured(env),
    newsletterAutoEnabled: env.NEWSLETTER_AUTO_ENABLED === 'true',
    donationsConfigured: isGoogleDonationsConfigured(env),
    searchConsoleConfigured: isGoogleSearchConsoleConfigured(env),
    runtimeCheck: probe ?? { checked: false, ok: false, tablesOk: false, rpcOk: false, checkedAt: null },
  };
}

export async function getSettings(
  request: Request,
  dependencies?: { probe?: (adminEmail: string) => Promise<SupabaseRuntimeProbeResult>; env?: Record<string, string | undefined> },
): Promise<Response> {
  const actor = await requireAdmin(request);
  if (!actor) return denied();
  const env = dependencies?.env ?? process.env;
  if (!adminSecretsConfigured(env)) {
    return json(adminSettingsPayload(env));
  }
  try {
    const probeFn = dependencies?.probe ?? (await import('./admin-data')).probeSupabaseRuntime;
    const probe = await probeFn(actor);
    return json(adminSettingsPayload(env, probe));
  } catch {
    return json(adminSettingsPayload(env, {
      checked: true,
      ok: false,
      tablesOk: false,
      rpcOk: false,
      checkedAt: new Date().toISOString(),
    }));
  }
}
