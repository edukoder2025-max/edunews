import 'server-only';

import { createAdminSupabaseClient } from './supabase-server';
import type { EditorialAttemptRecord } from './editorial-generation';
import type { PendingEditorialRecord } from './editorial-draft-service';
import { extraerApertura } from './editorial-validator';

/** Persists a validated pending draft together with notas_editor, fuentes_informe, citas_informe, and cifras_informe. */
export async function persistGeneratedEditorialDraft(record: PendingEditorialRecord): Promise<{ id: string }> {
  if (record.estado !== 'pending') throw new Error('editorial_draft_must_be_pending');
  const db = createAdminSupabaseClient();
  const { data, error } = await db
    .from('informes')
    .insert({
      slug: record.slug,
      titulo: record.titulo,
      formato: record.formato,
      genero: record.genero ?? record.notas.genero ?? null,
      genero_pieza: record.notas.genero_pieza,
      bajada: record.bajada,
      analisis: record.analisis,
      estado: 'pending',
    })
    .select('id')
    .single();
  if (error || !data?.id) throw new Error('editorial_draft_persistence_failed');
  const informeId = String(data.id);

  const rollback = async () => {
    try {
      await db.from('informes').delete().eq('id', informeId);
    } catch {
      // Best-effort cleanup of orphan pending row.
    }
  };

  try {
    const { notas } = record;
    const { error: notesError } = await db.from('notas_editor').insert({
      informe_id: informeId,
      formato: notas.formato,
      genero: notas.genero ?? record.genero ?? null,
      genero_pieza: notas.genero_pieza,
      lectura_completa: notas.lectura_completa ?? true,
      titular_analizado: notas.titular_analizado ?? null,
      actores_clave: notas.actores_clave ?? [],
      personas_verificadas: notas.personas_verificadas ?? [],
      observaciones: notas.observaciones,
      que_falta: notas.que_falta,
      editor: notas.editor,
    });
    if (notesError) throw notesError;

    const { error: criticasError } = await db.from('criticas_informe').insert(
      notas.criticas.map((c) => ({
        informe_id: informeId,
        que_afirma_nota: c.que_afirma_nota,
        cita_texto: c.cita_texto,
        cita_url: c.cita_url,
        dato_correcto: c.dato_correcto,
        fuente_donde_se_comprueba: c.fuente_donde_se_comprueba,
        es_error_factual_verificable: Boolean(c.es_error_factual_verificable),
      })),
    );
    if (criticasError) throw criticasError;

    const { error: sourcesError } = await db.from('fuentes_informe').insert(
      notas.fuentes.map((f) => ({
        informe_id: informeId,
        url: f.url,
        clase: f.clase,
        titulo_corto: f.titulo_corto,
        organismo_o_medio: f.organismo_o_medio,
        fecha_documento: f.fecha_documento,
        revisada_por: f.revisada_por,
        revisada_en: f.revisada_en,
      })),
    );
    if (sourcesError) throw sourcesError;

    if (notas.citas.length > 0) {
      const { error: quotesError } = await db.from('citas_informe').insert(
        notas.citas.map((c) => ({
          informe_id: informeId,
          texto: c.texto,
          url: c.url,
        })),
      );
      if (quotesError) throw quotesError;
    }

    if (notas.cifras.length > 0) {
      const { error: figuresError } = await db.from('cifras_informe').insert(
        notas.cifras.map((cf) => ({
          informe_id: informeId,
          valor: cf.valor,
          unidad: cf.unidad,
          periodo: cf.periodo,
          base_comparativa: cf.base_comparativa,
          url: cf.url,
        })),
      );
      if (figuresError) throw figuresError;
    }
  } catch {
    await rollback();
    throw new Error('editorial_draft_persistence_failed');
  }

  return { id: informeId };
}

/** Reads the first 12 normalized words from paragraph 0 of the most recent published informes. */
export async function listRecentPublishedAperturas(limit = 30, excludeInformeId?: string): Promise<string[]> {
  const db = createAdminSupabaseClient();
  let query = db
    .from('informes')
    .select('id,analisis')
    .eq('estado', 'published')
    .order('publicado_en', { ascending: false, nullsFirst: false })
    .limit(limit);
  if (excludeInformeId) {
    query = query.neq('id', excludeInformeId);
  }
  const { data, error } = await query;
  if (error || !data) return [];
  const aperturas: string[] = [];
  for (const row of data) {
    try {
      const decoded = JSON.parse(String(row.analisis ?? '{}')) as { parrafos?: unknown; report_text?: unknown };
      let primerParrafo = '';
      if (Array.isArray(decoded.parrafos) && typeof decoded.parrafos[0] === 'string') {
        primerParrafo = decoded.parrafos[0];
      } else if (typeof decoded.report_text === 'string') {
        primerParrafo = decoded.report_text.split(/\n+/).find((p) => p.trim()) ?? '';
      }
      const apertura = extraerApertura(primerParrafo);
      if (apertura) aperturas.push(apertura);
    } catch {
      // Ignore malformed rows.
    }
  }
  return aperturas;
}

/** Records one initiated Gemini HTTP attempt in public.api_usage without secrets, prompts, or invented dollar costs. */
export async function recordEditorialGeminiAttempt(attempt: EditorialAttemptRecord, model?: string): Promise<void> {
  const { error } = await createAdminSupabaseClient()
    .from('api_usage')
    .insert({
      servicio: 'gemini',
      ruta: '/api/admin/editorial/generate',
      llamadas: 1,
      costo_estimado: 0,
      metadata: {
        operation: 'editorial_draft_generation',
        role: attempt.role,
        attempt: attempt.totalAttempt,
        pass_attempt: attempt.passAttempt,
        ...(model ? { model } : {}),
      },
    });
  if (error) throw new Error('editorial_usage_record_failed');
}

/** Best-effort usage log for Gemini calls during pre-analysis of a selected coverage URL. */
export async function recordPreanalysisGeminiAttempt(model?: string): Promise<void> {
  try {
    await createAdminSupabaseClient()
      .from('api_usage')
      .insert({
        servicio: 'gemini',
        ruta: '/api/admin/editorial/preanalyze',
        llamadas: 1,
        costo_estimado: 0,
        metadata: {
          operation: 'editorial_preanalysis',
          role: 'GENERADORA',
          attempt: 1,
          ...(model ? { model } : {}),
        },
      });
  } catch {
    // Best-effort telemetry; pre-analysis never persists third-party article bodies.
  }
}
