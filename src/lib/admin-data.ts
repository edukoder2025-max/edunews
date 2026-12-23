import 'server-only';
import { createAdminSupabaseClient } from './supabase-server';
import type { AdminDecision } from './admin-auth';

export type QueueItem = {
  id: string;
  entity: 'titular' | 'cambio_titular' | 'grupo' | 'informe' | 'correccion';
  title: string;
  kind: 'analysis' | 'comparison';
  status: 'pending' | 'approved' | 'rejected' | 'published';
  slug?: string;
  publishedAt?: string | null;
  summary: string;
  sourceLabel: string;
  submittedAt: string;
};
export type AuditEntry = { itemId: string; decision: AdminDecision; adminEmail: string; decidedAt: string; note: string | null };
const entities = ['titular', 'cambio_titular', 'grupo', 'informe', 'correccion'] as const;
type Entity = typeof entities[number];
const tables: Record<Entity, string> = { titular: 'titulares', cambio_titular: 'cambios_titular', grupo: 'grupos', informe: 'informes', correccion: 'correcciones' };
const entityColumns = {
  titular: 'id,url_source,titulo,estado,primera_lectura_en,actualizado_en',
  cambio_titular: 'id,titulo_nuevo,estado,detectado_en,revisado_en',
  grupo: 'id,slug,titulo,analisis,estado,publicado_en,creado_en,actualizado_en',
  informe: 'id,slug,titulo,analisis,estado,publicado_en,creado_en,actualizado_en',
  correccion: 'id,nota,estado,publicado_en,creado_en',
} as const;
const iso = (value: unknown) => typeof value === 'string' ? value : new Date(0).toISOString();
function mapRow(entity: Entity, row: Record<string, unknown>): QueueItem {
  const title = String(row.titulo_nuevo ?? row.titulo ?? row.titulo ?? row.nota ?? 'Sin título');
  const summary = String(row.analisis ?? row.nota ?? (entity === 'titular' ? 'Titular de referencia; no incluye el cuerpo de la fuente.' : ''));
  return {
    id: `${entity}:${String(row.id)}`,
    entity,
    title,
    kind: entity === 'titular' || entity === 'cambio_titular' ? 'comparison' : 'analysis',
    status: row.estado as QueueItem['status'],
    ...(typeof row.slug === 'string' ? { slug: row.slug } : {}),
    ...(row.publicado_en !== undefined ? { publishedAt: typeof row.publicado_en === 'string' ? row.publicado_en : null } : {}),
    summary,
    sourceLabel: entity === 'titular' ? String(row.url_source ?? 'Referencia') : entity,
    submittedAt: iso(row.actualizado_en ?? row.creado_en ?? row.detectado_en ?? row.primera_lectura_en),
  };
}
function parseId(value: string): { entity: Entity; id: string } | null {
  let decoded = value;
  try { decoded = decodeURIComponent(value); } catch { decoded = value; }
  const split = decoded.indexOf(':');
  if (split < 1) return null;
  const entity = decoded.slice(0, split) as Entity, id = decoded.slice(split + 1);
  return entities.includes(entity) && /^[0-9a-f]{8}-[0-9a-f-]{27,}$/i.test(id) ? { entity, id } : null;
}
export async function listEditorialQueue() {
  const db = createAdminSupabaseClient();
  const items: QueueItem[] = [];
  for (const entity of entities) {
    const { data, error } = await db.from(tables[entity]).select(entityColumns[entity]).in('estado', ['pending', 'approved', 'rejected', 'published']).limit(200);
    if (error) throw new Error('editorial_queue_unavailable');
    for (const row of data ?? []) items.push(mapRow(entity, row as unknown as Record<string, unknown>));
  }
  items.sort((a,b) => a.status === b.status ? b.submittedAt.localeCompare(a.submittedAt) : a.status === 'pending' ? -1 : 1);
  const { data: revisions, error } = await db.from('revisiones').select('entidad,entidad_id,decision,admin_email,nota,creado_en').order('creado_en', { ascending: false }).limit(500);
  if (error) throw new Error('editorial_audit_unavailable');
  const audit: AuditEntry[] = (revisions ?? []).map((row) => ({ itemId: `${row.entidad}:${row.entidad_id}`, decision: row.decision as AdminDecision, adminEmail: row.admin_email, decidedAt: row.creado_en, note: row.nota }));
  return { items, audit };
}
export async function getEditorialItem(value: string) {
  const parsed = parseId(value); if (!parsed) return null;
  const { data, error } = await createAdminSupabaseClient().from(tables[parsed.entity]).select(entityColumns[parsed.entity]).eq('id', parsed.id).maybeSingle();
  if (error || !data) return null;
  return mapRow(parsed.entity, data as unknown as Record<string, unknown>);
}
export async function decideEditorialItem(value: string, decision: AdminDecision, adminEmail: string, note: string | null) {
  const parsed = parseId(value); if (!parsed) return null;
  const db = createAdminSupabaseClient();
  const { data, error } = await db.rpc('decide_editorial_item', { p_entity: parsed.entity, p_entity_id: parsed.id, p_decision: decision, p_admin_email: adminEmail, p_note: note });
  if (error) throw new Error('editorial_decision_failed');
  if (!data) return null;
  const item = mapRow(parsed.entity, data as Record<string, unknown>);
  return { item, audit: { itemId: item.id, decision, adminEmail, decidedAt: new Date().toISOString(), note } satisfies AuditEntry };
}

export async function updateEditorialInforme(
  value: string,
  changes: { title: string; reportText: string; comparisonText: string },
) {
  const parsed = parseId(value);
  if (!parsed || parsed.entity !== 'informe') return null;
  const db = createAdminSupabaseClient();
  const { data: existing, error: readError } = await db
    .from('informes')
    .select('id,slug,titulo,analisis,estado,publicado_en,creado_en,actualizado_en')
    .eq('id', parsed.id)
    .maybeSingle();
  if (readError || !existing) return null;
  if (existing.estado !== 'pending' && existing.estado !== 'approved') return { conflict: true as const };
  let payload: Record<string, unknown> = {};
  try {
    const decoded = JSON.parse(String(existing.analisis ?? '{}'));
    if (decoded && typeof decoded === 'object' && !Array.isArray(decoded)) payload = decoded as Record<string, unknown>;
  } catch { payload = {}; }
  const nextAnalisis = JSON.stringify({
    ...payload,
    report_text: changes.reportText.trim(),
    comparison_text: changes.comparisonText.trim(),
  }, null, 2);
  if (nextAnalisis.length > 30_000) throw new Error('editorial_draft_too_large');
  const { data: updated, error: updateError } = await db
    .from('informes')
    .update({ titulo: changes.title.trim(), analisis: nextAnalisis, actualizado_en: new Date().toISOString() })
    .eq('id', parsed.id)
    .in('estado', ['pending', 'approved'])
    .select(entityColumns.informe)
    .single();
  if (updateError || !updated) throw new Error('editorial_update_failed');
  return { item: mapRow('informe', updated as unknown as Record<string, unknown>) };
}

export async function publishEditorialInforme(value: string, adminEmail: string, note: string | null) {
  const parsed = parseId(value);
  if (!parsed || parsed.entity !== 'informe') return null;
  const db = createAdminSupabaseClient();
  const { data: existing, error: readError } = await db
    .from('informes')
    .select('id,slug,estado')
    .eq('id', parsed.id)
    .maybeSingle();
  if (readError || !existing) return null;
  if (existing.estado === 'pending') {
    const decided = await decideEditorialItem(value, 'approve', adminEmail, note ?? 'Aprobado y publicado desde panel admin');
    if (!decided) return { conflict: true as const };
  } else if (existing.estado !== 'approved') {
    return { conflict: true as const };
  }
  const now = new Date().toISOString();
  const { data: published, error: publishError } = await db
    .from('informes')
    .update({ estado: 'published', publicado_en: now, actualizado_en: now })
    .eq('id', parsed.id)
    .eq('estado', 'approved')
    .select(entityColumns.informe)
    .single();
  if (publishError || !published) throw new Error('editorial_publish_failed');
  const item = mapRow('informe', published as unknown as Record<string, unknown>);
  return {
    item,
    publishedUrl: item.slug ? `/informes/${item.slug}` : '/informes',
    audit: { itemId: item.id, decision: 'approve' as const, adminEmail, decidedAt: now, note: note ?? 'Aprobado y publicado desde panel admin' } satisfies AuditEntry,
  };
}

export async function unpublishEditorialInforme(value: string) {
  const parsed = parseId(value);
  if (!parsed || parsed.entity !== 'informe') return null;
  const db = createAdminSupabaseClient();
  const { data: existing, error: readError } = await db
    .from('informes')
    .select('id,estado')
    .eq('id', parsed.id)
    .maybeSingle();
  if (readError || !existing) return null;
  if (existing.estado !== 'published') return { conflict: true as const };
  const { data: updated, error: updateError } = await db
    .from('informes')
    .update({ estado: 'approved', publicado_en: null, actualizado_en: new Date().toISOString() })
    .eq('id', parsed.id)
    .eq('estado', 'published')
    .select(entityColumns.informe)
    .single();
  if (updateError || !updated) throw new Error('editorial_unpublish_failed');
  return { item: mapRow('informe', updated as unknown as Record<string, unknown>) };
}

export interface SupabaseRuntimeProbeResult {
  checked: boolean;
  ok: boolean;
  tablesOk: boolean;
  rpcOk: boolean;
  checkedAt: string | null;
}

const PROBE_NIL_UUID = '00000000-0000-0000-0000-000000000000';

/**
 * Strictly read-only live verification of the isolated Supabase project:
 * checks core tables (informes, revisiones, api_usage) and invokes decide_editorial_item
 * with a non-existent nil UUID (which verifies config.admin_email and returns null with zero writes).
 */
export async function probeSupabaseRuntime(adminEmail: string): Promise<SupabaseRuntimeProbeResult> {
  const checkedAt = new Date().toISOString();
  try {
    const db = createAdminSupabaseClient();
    const [informesRes, revisionesRes, usageRes] = await Promise.all([
      db.from('informes').select('id', { count: 'exact', head: true }),
      db.from('revisiones').select('id', { count: 'exact', head: true }),
      db.from('api_usage').select('id', { count: 'exact', head: true }),
    ]);
    const tablesOk = !informesRes.error && !revisionesRes.error && !usageRes.error;
    const rpcRes = await db.rpc('decide_editorial_item', {
      p_entity: 'informe',
      p_entity_id: PROBE_NIL_UUID,
      p_decision: 'approve',
      p_admin_email: adminEmail,
      p_note: null,
    });
    const rpcOk = !rpcRes.error && rpcRes.data === null;
    return {
      checked: true,
      ok: tablesOk && rpcOk,
      tablesOk,
      rpcOk,
      checkedAt,
    };
  } catch {
    return {
      checked: true,
      ok: false,
      tablesOk: false,
      rpcOk: false,
      checkedAt,
    };
  }
}
