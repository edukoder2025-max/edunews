import 'server-only';
import { createAdminSupabaseClient } from './supabase-server';
import type { AdminDecision } from './admin-auth';
import {
  BorradorSchema,
  construirTextoNotas,
  GeneroSchema,
  NotasEditorSchema,
  type GeneroPeriodistico,
  type TablaContrasteFila,
} from './editorial-schemas';
import { validarBorrador, type Formato } from './editorial-validator';
import { listRecentPublishedAperturas } from './editorial-draft-persistence';

export type QueueItem = {
  id: string;
  entity: 'titular' | 'cambio_titular' | 'grupo' | 'informe' | 'correccion';
  title: string;
  kind: 'analysis' | 'comparison';
  status: 'pending' | 'approved' | 'rejected' | 'published';
  slug?: string;
  formato?: Formato | null;
  genero?: GeneroPeriodistico | null;
  bajada?: string | null;
  approvedBy?: string | null;
  approvedAt?: string | null;
  publishedAt?: string | null;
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
  informe: 'id,slug,titulo,formato,genero,bajada,analisis,estado,aprobado_por,aprobado_en,publicado_en,creado_en,actualizado_en',
  correccion: 'id,nota,estado,publicado_en,creado_en',
} as const;

const iso = (value: unknown) => (typeof value === 'string' ? value : new Date(0).toISOString());

function mapRow(entity: Entity, row: Record<string, unknown>): QueueItem {
  const title = String(row.titulo_nuevo ?? row.titulo ?? row.nota ?? 'Sin título');
  const summary = String(row.analisis ?? row.nota ?? (entity === 'titular' ? 'Titular de referencia; no incluye el cuerpo de la fuente.' : ''));
  const formato = row.formato === 'informe' || row.formato === 'nota_breve' ? row.formato : null;
  const generoCheck = GeneroSchema.safeParse(row.genero);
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
      bajada: typeof row.bajada === 'string' ? row.bajada : null,
      approvedBy: typeof row.aprobado_por === 'string' ? row.aprobado_por : null,
      approvedAt: typeof row.aprobado_en === 'string' ? row.aprobado_en : null,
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

export async function listEditorialQueue() {
  const db = createAdminSupabaseClient();
  const items: QueueItem[] = [];
  for (const entity of entities) {
    const { data, error } = await db
      .from(tables[entity])
      .select(entityColumns[entity])
      .in('estado', ['pending', 'approved', 'rejected', 'published'])
      .limit(200);
    if (error) throw new Error('editorial_queue_unavailable');
    for (const row of data ?? []) items.push(mapRow(entity, row as unknown as Record<string, unknown>));
  }
  items.sort((a, b) => (a.status === b.status ? b.submittedAt.localeCompare(a.submittedAt) : a.status === 'pending' ? -1 : 1));
  const { data: revisions, error } = await db
    .from('revisiones')
    .select('entidad,entidad_id,decision,admin_email,nota,creado_en')
    .order('creado_en', { ascending: false })
    .limit(500);
  if (error) throw new Error('editorial_audit_unavailable');
  const audit: AuditEntry[] = (revisions ?? []).map((row) => ({
    itemId: `${row.entidad}:${row.entidad_id}`,
    decision: row.decision as AdminDecision,
    adminEmail: row.admin_email,
    decidedAt: row.creado_en,
    note: row.nota,
  }));
  return { items, audit };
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
    .select('id,slug,titulo,formato,genero,bajada,analisis,estado')
    .eq('id', parsed.id)
    .maybeSingle();
  if (readError || !existing) return null;
  if (existing.estado !== 'pending' && existing.estado !== 'approved') return { conflict: true as const };

  const [notasRes, fuentesRes, citasRes, cifrasRes] = await Promise.all([
    db
      .from('notas_editor')
      .select('formato,genero,lectura_completa,titular_analizado,actores_clave,observaciones,que_falta,editor')
      .eq('informe_id', parsed.id)
      .limit(1)
      .maybeSingle(),
    db
      .from('fuentes_informe')
      .select('url,clase,titulo_corto,organismo_o_medio,fecha_documento,revisada_por,revisada_en')
      .eq('informe_id', parsed.id),
    db.from('citas_informe').select('texto,url').eq('informe_id', parsed.id),
    db.from('cifras_informe').select('valor,unidad,periodo,base_comparativa,url').eq('informe_id', parsed.id),
  ]);

  if (notasRes.error || fuentesRes.error || citasRes.error || cifrasRes.error) {
    throw new Error('editorial_validation_read_failed');
  }

  if (!notasRes.data) {
    return { validationErrors: ['No hay notas del editor cargadas para este informe.'] };
  }

  const generoCheck = GeneroSchema.safeParse(notasRes.data.genero ?? existing.genero);
  const notasParsed = NotasEditorSchema.safeParse({
    formato: notasRes.data.formato,
    ...(generoCheck.success ? { genero: generoCheck.data } : {}),
    ...(typeof notasRes.data.lectura_completa === 'boolean' ? { lectura_completa: notasRes.data.lectura_completa } : {}),
    ...(typeof notasRes.data.titular_analizado === 'string' && notasRes.data.titular_analizado.trim()
      ? { titular_analizado: notasRes.data.titular_analizado }
      : {}),
    ...(Array.isArray(notasRes.data.actores_clave) && notasRes.data.actores_clave.length > 0
      ? { actores_clave: notasRes.data.actores_clave }
      : {}),
    observaciones: notasRes.data.observaciones ?? [],
    que_falta: notasRes.data.que_falta ?? '',
    editor: notasRes.data.editor ?? '',
    fuentes: (fuentesRes.data ?? []).map((f) => ({
      url: f.url,
      clase: f.clase,
      titulo_corto: f.titulo_corto,
      organismo_o_medio: f.organismo_o_medio,
      fecha_documento: f.fecha_documento ? String(f.fecha_documento).slice(0, 10) : '',
      revisada_por: f.revisada_por ?? null,
      revisada_en: f.revisada_en ?? null,
    })),
    citas: (citasRes.data ?? []).map((c) => ({ texto: c.texto, url: c.url })),
    cifras: (cifrasRes.data ?? []).map((cf) => ({
      valor: cf.valor,
      unidad: cf.unidad,
      periodo: cf.periodo,
      base_comparativa: cf.base_comparativa ?? null,
      url: cf.url,
    })),
  });
  if (!notasParsed.success) {
    return {
      validationErrors: notasParsed.error.issues.map((i) => {
        const p = i.path.join('.');
        return p ? `Notas (${p}): ${i.message}` : i.message;
      }),
    };
  }

  let decodedAnalisis: {
    formato?: unknown;
    genero?: unknown;
    titulo?: unknown;
    bajada?: unknown;
    parrafos?: unknown;
    tabla_contraste?: unknown;
  } = {};
  try {
    const raw = JSON.parse(String(existing.analisis ?? '{}'));
    if (raw && typeof raw === 'object' && !Array.isArray(raw)) {
      decodedAnalisis = raw as typeof decodedAnalisis;
    }
  } catch {
    return { validationErrors: ['El contenido almacenado del borrador no es JSON válido.'] };
  }

  const borradorParsed = BorradorSchema.safeParse({
    formato: existing.formato ?? decodedAnalisis.formato,
    ...(generoCheck.success ? { genero: generoCheck.data } : {}),
    titulo: existing.titulo ?? decodedAnalisis.titulo,
    bajada: existing.bajada ?? decodedAnalisis.bajada,
    parrafos: decodedAnalisis.parrafos,
    ...(Array.isArray(decodedAnalisis.tabla_contraste) ? { tabla_contraste: decodedAnalisis.tabla_contraste } : {}),
  });
  if (!borradorParsed.success) {
    return {
      validationErrors: borradorParsed.error.issues.map((i) => {
        const p = i.path.join('.');
        return p ? `Borrador (${p}): ${i.message}` : i.message;
      }),
    };
  }

  const aperturasPrevias = await listRecentPublishedAperturas(30, parsed.id);
  const resultado = validarBorrador(
    {
      formato: borradorParsed.data.formato,
      genero: notasParsed.data.genero,
      titulo: borradorParsed.data.titulo,
      bajada: borradorParsed.data.bajada,
      parrafos: borradorParsed.data.parrafos,
      tabla_contraste: borradorParsed.data.tabla_contraste,
    },
    {
      genero: notasParsed.data.genero,
      actoresClave: notasParsed.data.actores_clave,
      mediosAnalizados: notasParsed.data.fuentes
        .filter((f) => f.clase === 'cobertura_analizada')
        .map((f) => f.organismo_o_medio),
      citas: notasParsed.data.citas,
      textoNotas: construirTextoNotas(notasParsed.data),
    },
    aperturasPrevias,
  );
  if (!resultado.ok) {
    return { validationErrors: resultado.errores };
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
      aprobado_por: adminEmail,
      aprobado_en: now,
      publicado_en: now,
      actualizado_en: now,
    })
    .eq('id', parsed.id)
    .eq('estado', 'approved')
    .select(entityColumns.informe)
    .single();
  if (publishError || !published) throw new Error('editorial_publish_failed');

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
