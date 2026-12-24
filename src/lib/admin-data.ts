import 'server-only';
import { createAdminSupabaseClient } from './supabase-server';
import type { AdminDecision } from './admin-auth';
import {
  GeneroPiezaSchema,
  GeneroSchema,
  type GeneroPeriodistico,
  type GeneroPieza,
  type TablaContrasteFila,
} from './editorial-schemas';
import {
  computeOutletDistribution,
  type OutletConcentrationSummary,
  type PublishedOutletWindowRecord,
} from './editorial-concentration';
import { evaluateInformeForPublication } from './editorial-publish-guard';
import { type Formato } from './editorial-validator';
import { listRecentPublishedAperturas } from './editorial-draft-persistence';

export type QueueItem = {
  id: string;
  entity: 'titular' | 'cambio_titular' | 'grupo' | 'informe' | 'correccion';
  title: string;
  kind: 'analysis' | 'comparison';
  status: 'pending' | 'approved' | 'rejected' | 'published' | 'despublicado';
  slug?: string;
  formato?: Formato | null;
  genero?: GeneroPeriodistico | null;
  generoPieza?: GeneroPieza | null;
  bajada?: string | null;
  approvedBy?: string | null;
  approvedAt?: string | null;
  publishedAt?: string | null;
  unpublishedAt?: string | null;
  unpublishReason?: string | null;
  summary: string;
  sourceLabel: string;
  submittedAt: string;
};

export type AuditEntry = {
  itemId: string;
  decision: AdminDecision;
  adminEmail: string;
  decidedAt: string;
  note: string | null;
};

const entities = ['titular', 'cambio_titular', 'grupo', 'informe', 'correccion'] as const;
type Entity = typeof entities[number];
const tables: Record<Entity, string> = {
  titular: 'titulares',
  cambio_titular: 'cambios_titular',
  grupo: 'grupos',
  informe: 'informes',
  correccion: 'correcciones',
};
const entityColumns = {
  titular: 'id,url_source,titulo,estado,primera_lectura_en,actualizado_en',
  cambio_titular: 'id,titulo_nuevo,estado,detectado_en,revisado_en',
  grupo: 'id,slug,titulo,analisis,estado,publicado_en,creado_en,actualizado_en',
  informe: 'id,slug,titulo,formato,genero,genero_pieza,bajada,analisis,estado,aprobado_por,aprobado_en,publicado_en,despublicado_en,despublicado_motivo,creado_en,actualizado_en',
  correccion: 'id,nota,estado,publicado_en,creado_en',
} as const;

const iso = (value: unknown) => (typeof value === 'string' ? value : new Date(0).toISOString());

function mapRow(entity: Entity, row: Record<string, unknown>): QueueItem {
  const title = String(row.titulo_nuevo ?? row.titulo ?? row.nota ?? 'Sin título');
  const summary = String(row.analisis ?? row.nota ?? (entity === 'titular' ? 'Titular de referencia; no incluye el cuerpo de la fuente.' : ''));
  const formato = row.formato === 'informe' || row.formato === 'nota_breve' ? row.formato : null;
  const generoCheck = GeneroSchema.safeParse(row.genero);
  const generoPiezaCheck = GeneroPiezaSchema.safeParse(row.genero_pieza);
  return {
    id: `${entity}:${String(row.id)}`,
    entity,
    title,
    kind: entity === 'titular' || entity === 'cambio_titular' ? 'comparison' : 'analysis',
    status: row.estado as QueueItem['status'],
    ...(typeof row.slug === 'string' ? { slug: row.slug } : {}),
    ...(entity === 'informe' ? {
      formato,
      genero: generoCheck.success ? generoCheck.data : null,
      generoPieza: generoPiezaCheck.success ? generoPiezaCheck.data : null,
      bajada: typeof row.bajada === 'string' ? row.bajada : null,
      approvedBy: typeof row.aprobado_por === 'string' ? row.aprobado_por : null,
      approvedAt: typeof row.aprobado_en === 'string' ? row.aprobado_en : null,
      unpublishedAt: typeof row.despublicado_en === 'string' ? row.despublicado_en : null,
      unpublishReason: typeof row.despublicado_motivo === 'string' ? row.despublicado_motivo : null,
    } : {}),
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
  const entity = decoded.slice(0, split) as Entity;
  const id = decoded.slice(split + 1);
  return entities.includes(entity) && /^[0-9a-f]{8}-[0-9a-f-]{27,}$/i.test(id) ? { entity, id } : null;
}

async function loadRecentPublishedOutletRecords(
  db: ReturnType<typeof createAdminSupabaseClient>,
): Promise<PublishedOutletWindowRecord[]> {
  const cutoffIso = new Date(Date.now() - 30 * 24 * 60 * 60 * 1000).toISOString();
  const { data: publishedRows, error: pubError } = await db
    .from('informes')
    .select('id,publicado_en,creado_en')
    .eq('estado', 'published')
    .gte('publicado_en', cutoffIso)
    .limit(500);
  if (pubError || !publishedRows || publishedRows.length === 0) return [];

  const ids = publishedRows.map((r) => String(r.id));
  const { data: coverageRows, error: covError } = await db
    .from('fuentes_informe')
    .select('informe_id,organismo_o_medio')
    .eq('clase', 'cobertura_analizada')
    .in('informe_id', ids);
  if (covError) return [];

  const outletsByInforme = new Map<string, string[]>();
  for (const cov of coverageRows ?? []) {
    const informeId = String(cov.informe_id);
    const medio = String(cov.organismo_o_medio ?? '').trim();
    if (!medio) continue;
    const list = outletsByInforme.get(informeId) ?? [];
    list.push(medio);
    outletsByInforme.set(informeId, list);
  }

  return publishedRows.map((row) => ({
    id: String(row.id),
    publishedAt: typeof row.publicado_en === 'string' ? row.publicado_en : String(row.creado_en ?? ''),
    outlets: outletsByInforme.get(String(row.id)) ?? [],
  }));
}

export async function listEditorialQueue() {
  const db = createAdminSupabaseClient();
  const items: QueueItem[] = [];
  for (const entity of entities) {
    const estados = entity === 'informe'
      ? ['pending', 'approved', 'rejected', 'published', 'despublicado']
      : ['pending', 'approved', 'rejected', 'published'];
    const { data, error } = await db
      .from(tables[entity])
      .select(entityColumns[entity])
      .in('estado', estados)
      .limit(200);
    if (error) throw new Error('editorial_queue_unavailable');
    for (const row of data ?? []) items.push(mapRow(entity, row as unknown as Record<string, unknown>));
  }
  items.sort((a, b) => (a.status === b.status ? b.submittedAt.localeCompare(a.submittedAt) : a.status === 'pending' ? -1 : 1));
  const [revisionsRes, recentOutlets] = await Promise.all([
    db
      .from('revisiones')
      .select('entidad,entidad_id,decision,admin_email,nota,creado_en')
      .order('creado_en', { ascending: false })
      .limit(500),
    loadRecentPublishedOutletRecords(db),
  ]);
  if (revisionsRes.error) throw new Error('editorial_audit_unavailable');
  const audit: AuditEntry[] = (revisionsRes.data ?? []).map((row) => ({
    itemId: `${row.entidad}:${row.entidad_id}`,
    decision: row.decision as AdminDecision,
    adminEmail: row.admin_email,
    decidedAt: row.creado_en,
    note: row.nota,
  }));
  const concentration: OutletConcentrationSummary = computeOutletDistribution(recentOutlets);
  return { items, audit, concentration };
}

export async function getEditorialItem(value: string) {
  const parsed = parseId(value);
  if (!parsed) return null;
  const { data, error } = await createAdminSupabaseClient()
    .from(tables[parsed.entity])
    .select(entityColumns[parsed.entity])
    .eq('id', parsed.id)
    .maybeSingle();
  if (error || !data) return null;
  return mapRow(parsed.entity, data as unknown as Record<string, unknown>);
}

export async function decideEditorialItem(value: string, decision: AdminDecision, adminEmail: string, note: string | null) {
  const parsed = parseId(value);
  if (!parsed) return null;
  const db = createAdminSupabaseClient();
  const { data, error } = await db.rpc('decide_editorial_item', {
    p_entity: parsed.entity,
    p_entity_id: parsed.id,
    p_decision: decision,
    p_admin_email: adminEmail,
    p_note: note,
  });
  if (error) throw new Error('editorial_decision_failed');
  if (!data) return null;
  const item = mapRow(parsed.entity, data as Record<string, unknown>);
  return {
    item,
    audit: { itemId: item.id, decision, adminEmail, decidedAt: new Date().toISOString(), note } satisfies AuditEntry,
  };
}

export type InformeUpdateInput =
  | { titulo: string; bajada: string; parrafos: string[]; tabla_contraste?: TablaContrasteFila[] }
  | { title: string; reportText: string; comparisonText: string };

export async function updateEditorialInforme(value: string, changes: InformeUpdateInput) {
  const parsed = parseId(value);
  if (!parsed || parsed.entity !== 'informe') return null;
  const db = createAdminSupabaseClient();
  const { data: existing, error: readError } = await db
    .from('informes')
    .select('id,slug,titulo,formato,genero,bajada,analisis,estado,aprobado_por,aprobado_en,publicado_en,creado_en,actualizado_en')
    .eq('id', parsed.id)
    .maybeSingle();
  if (readError || !existing) return null;
  if (existing.estado !== 'pending' && existing.estado !== 'approved') return { conflict: true as const };

  let payload: Record<string, unknown> = {};
  try {
    const decoded = JSON.parse(String(existing.analisis ?? '{}'));
    if (decoded && typeof decoded === 'object' && !Array.isArray(decoded)) {
      payload = decoded as Record<string, unknown>;
    }
  } catch {
    payload = {};
  }

  let nextTitulo: string;
  let nextBajada: string | null = typeof existing.bajada === 'string' ? existing.bajada : null;
  let nextPayload: Record<string, unknown>;

  if ('parrafos' in changes) {
    nextTitulo = changes.titulo.trim();
    nextBajada = changes.bajada.trim();
    const cleanParrafos = changes.parrafos.map((p) => p.trim()).filter(Boolean);
    nextPayload = {
      ...payload,
      titulo: nextTitulo,
      bajada: nextBajada,
      parrafos: cleanParrafos,
      report_text: cleanParrafos.join('\n\n'),
      ...(changes.tabla_contraste !== undefined ? { tabla_contraste: changes.tabla_contraste } : {}),
    };
  } else {
    nextTitulo = changes.title.trim();
    const cleanReport = changes.reportText.trim();
    const splitParrafos = cleanReport.split(/\n{2,}/).map((p) => p.trim()).filter(Boolean);
    nextPayload = {
      ...payload,
      titulo: nextTitulo,
      report_text: cleanReport,
      comparison_text: changes.comparisonText.trim(),
      ...(Array.isArray(payload.parrafos) ? { parrafos: splitParrafos } : {}),
    };
  }

  const nextAnalisis = JSON.stringify(nextPayload, null, 2);
  if (nextAnalisis.length > 40_000) throw new Error('editorial_draft_too_large');

  const updateFields: Record<string, unknown> = {
    titulo: nextTitulo,
    analisis: nextAnalisis,
    actualizado_en: new Date().toISOString(),
  };
  if (nextBajada !== null) updateFields.bajada = nextBajada;

  const { data: updated, error: updateError } = await db
    .from('informes')
    .update(updateFields)
    .eq('id', parsed.id)
    .in('estado', ['pending', 'approved'])
    .select(entityColumns.informe)
    .single();
  if (updateError || !updated) throw new Error('editorial_update_failed');
  return { item: mapRow('informe', updated as unknown as Record<string, unknown>) };
}

/**
 * Validates editor notes, source review status, genre classification, draft structure,
 * and opening uniqueness BEFORE approving or publishing.
 */
export async function publishEditorialInforme(value: string, adminEmail: string, note: string | null) {
  const parsed = parseId(value);
  if (!parsed || parsed.entity !== 'informe') return null;
  const db = createAdminSupabaseClient();

  const { data: existing, error: readError } = await db
    .from('informes')
    .select('id,slug,titulo,formato,genero,genero_pieza,bajada,analisis,estado')
    .eq('id', parsed.id)
    .maybeSingle();
  if (readError || !existing) return null;
  if (existing.estado !== 'pending' && existing.estado !== 'approved' && existing.estado !== 'despublicado') {
    return { conflict: true as const };
  }

  const [notasRes, fuentesRes, citasRes, cifrasRes, criticasRes, recentOutlets] = await Promise.all([
    db
      .from('notas_editor')
      .select('formato,genero,genero_pieza,lectura_completa,titular_analizado,actores_clave,personas_verificadas,observaciones,que_falta,editor')
      .eq('informe_id', parsed.id)
      .limit(1)
      .maybeSingle(),
    db
      .from('fuentes_informe')
      .select('url,clase,titulo_corto,organismo_o_medio,fecha_documento,revisada_por,revisada_en')
      .eq('informe_id', parsed.id),
    db.from('citas_informe').select('texto,url').eq('informe_id', parsed.id),
    db.from('cifras_informe').select('valor,unidad,periodo,base_comparativa,url').eq('informe_id', parsed.id),
    db
      .from('criticas_informe')
      .select('que_afirma_nota,cita_texto,cita_url,dato_correcto,fuente_donde_se_comprueba,es_error_factual_verificable')
      .eq('informe_id', parsed.id),
    loadRecentPublishedOutletRecords(db),
  ]);

  if (notasRes.error || fuentesRes.error || citasRes.error || cifrasRes.error || criticasRes.error) {
    throw new Error('editorial_validation_read_failed');
  }

  const aperturasPrevias = await listRecentPublishedAperturas(30, parsed.id);
  const evaluation = evaluateInformeForPublication({
    informe: existing,
    notas: notasRes.data,
    fuentes: fuentesRes.data ?? [],
    citas: citasRes.data ?? [],
    cifras: cifrasRes.data ?? [],
    criticas: criticasRes.data ?? [],
    recentOutlets,
    aperturasPrevias,
  });
  if (!evaluation.ok) {
    return { validationErrors: evaluation.validationErrors };
  }

  if (existing.estado === 'pending') {
    const decided = await decideEditorialItem(value, 'approve', adminEmail, note ?? 'Aprobado y publicado desde panel admin');
    if (!decided) return { conflict: true as const };
  }

  const now = new Date().toISOString();
  const { data: published, error: publishError } = await db
    .from('informes')
    .update({
      estado: 'published',
      genero_pieza: evaluation.notas.genero_pieza,
      aprobado_por: adminEmail,
      aprobado_en: now,
      publicado_en: now,
      actualizado_en: now,
    })
    .eq('id', parsed.id)
    .in('estado', ['approved', 'despublicado'])
    .select(entityColumns.informe)
    .single();
  if (publishError || !published) throw new Error('editorial_publish_failed');

  if (existing.estado !== 'pending') {
    try {
      await db.from('revisiones').insert({
        entidad: 'informe',
        entidad_id: parsed.id,
        decision: 'approve',
        admin_email: adminEmail.toLowerCase(),
        nota: note ?? 'Publicado desde panel admin',
      });
    } catch {
      // Optional audit row on re-publish.
    }
  }

  const item = mapRow('informe', published as unknown as Record<string, unknown>);
  return {
    item,
    publishedUrl: item.slug ? `/informes/${item.slug}` : '/informes',
    audit: {
      itemId: item.id,
      decision: 'approve' as const,
      adminEmail,
      decidedAt: now,
      note: note ?? 'Aprobado y publicado desde panel admin',
    } satisfies AuditEntry,
  };
}

export async function unpublishEditorialInforme(value: string, adminEmail?: string, reason?: string | null) {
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
  const now = new Date().toISOString();
  const cleanReason = reason?.trim() || 'Despublicado desde panel administrativo';
  const { data: updated, error: updateError } = await db
    .from('informes')
    .update({
      estado: 'despublicado',
      publicado_en: null,
      despublicado_en: now,
      despublicado_motivo: cleanReason,
      actualizado_en: now,
    })
    .eq('id', parsed.id)
    .eq('estado', 'published')
    .select(entityColumns.informe)
    .single();
  if (updateError || !updated) throw new Error('editorial_unpublish_failed');
  if (adminEmail) {
    try {
      await db.from('revisiones').insert({
        entidad: 'informe',
        entidad_id: parsed.id,
        decision: 'unpublish',
        admin_email: adminEmail.toLowerCase(),
        nota: `Estado anterior: ${existing.estado}. Motivo: ${cleanReason}`,
      });
    } catch {
      // Best-effort audit record on unpublish.
    }
  }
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
 * checks core tables (informes, revisiones, api_usage, notas_editor, fuentes_informe)
 * and invokes decide_editorial_item with a non-existent nil UUID (zero writes).
 */
export async function probeSupabaseRuntime(adminEmail: string): Promise<SupabaseRuntimeProbeResult> {
  const checkedAt = new Date().toISOString();
  try {
    const db = createAdminSupabaseClient();
    const [informesRes, revisionesRes, usageRes, notasRes, fuentesRes] = await Promise.all([
      db.from('informes').select('id', { count: 'exact', head: true }),
      db.from('revisiones').select('id', { count: 'exact', head: true }),
      db.from('api_usage').select('id', { count: 'exact', head: true }),
      db.from('notas_editor').select('id', { count: 'exact', head: true }),
      db.from('fuentes_informe').select('id', { count: 'exact', head: true }),
    ]);
    const tablesOk = !informesRes.error && !revisionesRes.error && !usageRes.error && !notasRes.error && !fuentesRes.error;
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
