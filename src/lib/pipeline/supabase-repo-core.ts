import type { SupabaseClient } from '@supabase/supabase-js';
import type { PublishedOutletWindowRecord } from '../editorial-concentration';
import type { ControlesResult } from './controles';
import type {
  FullExecutionSnapshot,
  PipelineRepository,
  StoredAuditoriaRecord,
  StoredBorradorRecord,
  StoredExecutionRecord,
  StoredNotaHumanaRecord,
} from './orchestrator';
import type { PreflightCachedMatch } from './preflight';
import type { AnalistaOutput, AuditorOutput, EstadoPipeline, RedactorDraft } from './schemas';

export const EXECUTION_SELECT_COLS =
  'id,slug_informe,estado,etapa,ciclos,url_pieza,url_canonica,url_hash,medio,medio_slug,publicado_segun_medio,visto_por_sistema,observaciones_editor,citas_editor,fuentes_editor,genero,titular_pieza,encuadre,lectura_automatica,robots_permitido,tokens_por_clave,errores,motivo_cierre,pausa_clave_rol,pausa_motivo,informe_id,aprobado_por,aprobado_en,version_vista,puntaje_radar,hipotesis_neutral,riesgos,lote_descartadas,derecho_a_replica,meta_descripcion,creado_en,actualizado_en';

export type PipelineSharedRepo = Pick<
  PipelineRepository,
  | 'updateExecution'
  | 'getExecutionFull'
  | 'saveAfirmaciones'
  | 'saveVerificationArtifacts'
  | 'saveBorradorVersion'
  | 'saveAuditoria'
  | 'addHumanNote'
>;

export async function listRecentPublishedOutletsFromClient(
  db: SupabaseClient,
  days = 30,
): Promise<PublishedOutletWindowRecord[]> {
  const cutoff = new Date(Date.now() - days * 24 * 60 * 60 * 1000).toISOString();
  const { data: pubRows, error } = await db
    .from('informes')
    .select('id,publicado_en,creado_en')
    .eq('estado', 'published')
    .gte('publicado_en', cutoff)
    .limit(500);
  if (error || !pubRows?.length) return [];
  const ids = pubRows.map((r) => String(r.id));
  const { data: covRows } = await db
    .from('fuentes_informe')
    .select('informe_id,organismo_o_medio')
    .eq('clase', 'cobertura_analizada')
    .in('informe_id', ids);
  const byId = new Map<string, string[]>();
  for (const c of covRows ?? []) {
    const key = String(c.informe_id);
    const list = byId.get(key) ?? [];
    list.push(String(c.organismo_o_medio));
    byId.set(key, list);
  }
  return pubRows.map((r) => ({
    id: String(r.id),
    publishedAt: typeof r.publicado_en === 'string' ? r.publicado_en : String(r.creado_en),
    outlets: byId.get(String(r.id)) ?? [],
  }));
}

export async function findCachedByUrlHashFromClient(
  db: SupabaseClient,
  urlHash: string,
): Promise<PreflightCachedMatch | null> {
  const { data, error } = await db
    .from('pipeline_ejecuciones')
    .select('id,estado,actualizado_en')
    .eq('url_hash', urlHash)
    .in('estado', [
      'candidata',
      'aprobada_por_humano',
      'tema_cargado',
      'preflight_ok',
      'analizado',
      'verificado',
      'borrador',
      'redactado',
      'auditado',
      'pendiente_humano',
      'publicado',
      'sin_base',
      'fuente_no_localizada',
      'sin_hallazgos',
      'descartado_por_genero',
    ])
    .order('actualizado_en', { ascending: false })
    .limit(1)
    .maybeSingle();
  if (error || !data) return null;
  return {
    ejecucionId: String(data.id),
    estado: data.estado as EstadoPipeline,
    updatedAt: String(data.actualizado_en),
  };
}

export async function createExecutionFromClient(
  db: SupabaseClient,
  input: Omit<StoredExecutionRecord, 'id' | 'creado_en' | 'actualizado_en'>,
): Promise<StoredExecutionRecord> {
  const { data, error } = await db
    .from('pipeline_ejecuciones')
    .insert(input)
    .select(EXECUTION_SELECT_COLS)
    .single();
  if (error || !data) {
    throw new Error(
      `pipeline_create_execution_failed: ${error?.code ?? 'no_data'} ${error?.message ?? ''}`.trim(),
    );
  }
  return data as unknown as StoredExecutionRecord;
}

export function createPipelineSharedRepo(db: SupabaseClient): PipelineSharedRepo {
  return {
    async updateExecution(id, patch): Promise<StoredExecutionRecord> {
      const { data, error } = await db
        .from('pipeline_ejecuciones')
        .update({ ...patch, actualizado_en: new Date().toISOString() })
        .eq('id', id)
        .select(EXECUTION_SELECT_COLS)
        .single();
      if (error || !data) {
        throw new Error(
          `pipeline_update_execution_failed: ${error?.code ?? 'no_data'} ${error?.message ?? ''}`.trim(),
        );
      }
      return data as unknown as StoredExecutionRecord;
    },

    async getExecutionFull(id: string): Promise<FullExecutionSnapshot | null> {
      const { data: ex, error } = await db
        .from('pipeline_ejecuciones')
        .select(EXECUTION_SELECT_COLS)
        .eq('id', id)
        .maybeSingle();
      if (error || !ex) return null;

      const [afRes, libroRes, halRes, fRes, cifRes, borRes, audRes, notasRes] = await Promise.all([
        db.from('pipeline_afirmaciones').select('afirmacion_id,texto,tipo,cita_corta,verificable_con').eq('ejecucion_id', id).order('creado_en'),
        db.from('pipeline_libro').select('afirmacion_id,fuente_url,ubicacion,cita_corta,dato,estado,nota,validado_en_codigo,motivo_invalidacion').eq('ejecucion_id', id).order('creado_en'),
        db.from('pipeline_hallazgos').select('tipo,afirmacion_id,dato_correcto,fuente_url,gravedad,validado_en_codigo,motivo_invalidacion').eq('ejecucion_id', id).order('creado_en'),
        db.from('pipeline_fuentes').select('url,clase,organismo,fecha_documento,publicado_segun_medio,visto_por_sistema,publicado_verificado,http_status,dominio_plausible').eq('ejecucion_id', id).order('creado_en'),
        db.from('pipeline_cifras').select('valor,unidad,periodo,base_comparativa,fuente_url,validado_en_codigo,motivo_invalidacion').eq('ejecucion_id', id).order('creado_en'),
        db.from('pipeline_borradores').select('id,version,formato,titulo,bajada,parrafos,modelo,prompt_version,creado_en').eq('ejecucion_id', id).order('version'),
        db.from('pipeline_auditorias').select('id,borrador_id,ciclo,veredicto,puntajes,problemas,objeciones_fuertes,instrucciones_correccion,resumen_para_dueno,modelo,prompt_version,creado_en').eq('ejecucion_id', id).order('creado_en'),
        db.from('pipeline_notas_humanas').select('id,autor,decision,nota,creado_en').eq('ejecucion_id', id).order('creado_en'),
      ]);

      const execution = ex as unknown as StoredExecutionRecord;
      const libroRows: ControlesResult['libro'] = (libroRes.data ?? []).map((r) => ({
        afirmacion_id: String(r.afirmacion_id),
        evidencia: {
          fuente_url: String(r.fuente_url),
          ubicacion: String(r.ubicacion),
          cita_corta: typeof r.cita_corta === 'string' ? r.cita_corta : null,
          dato: String(r.dato),
        },
        estado: r.estado as ControlesResult['libro'][number]['estado'],
        nota: String(r.nota ?? ''),
        validado_en_codigo: Boolean(r.validado_en_codigo),
        motivo_invalidacion: typeof r.motivo_invalidacion === 'string' ? r.motivo_invalidacion : null,
      }));
      const hallazgosRows: ControlesResult['hallazgos'] = (halRes.data ?? []).map((r) => ({
        tipo: r.tipo as ControlesResult['hallazgos'][number]['tipo'],
        afirmacion_id: String(r.afirmacion_id),
        dato_correcto: String(r.dato_correcto),
        fuente_url: String(r.fuente_url),
        gravedad: r.gravedad as ControlesResult['hallazgos'][number]['gravedad'],
        validado_en_codigo: Boolean(r.validado_en_codigo),
        motivo_invalidacion: typeof r.motivo_invalidacion === 'string' ? r.motivo_invalidacion : null,
      }));
      const fuentesRows = (fRes.data ?? []).map((r) => ({
        url: String(r.url),
        clase: r.clase as 'fuente_primaria' | 'fuente_declarativa' | 'cobertura_analizada' | 'contexto',
        organismo: String(r.organismo),
        fecha_documento: String(r.fecha_documento ?? execution.publicado_segun_medio).slice(0, 10),
        http_status: typeof r.http_status === 'number' ? r.http_status : null,
        dominio_plausible: Boolean(r.dominio_plausible),
        visto_por_sistema: String(r.visto_por_sistema),
        publicado_segun_medio: String(r.publicado_segun_medio ?? execution.publicado_segun_medio),
        publicado_verificado: typeof r.publicado_verificado === 'string' ? r.publicado_verificado : null,
      }));
      const cifrasRows: ControlesResult['cifras'] = (cifRes.data ?? []).map((r) => ({
        valor: String(r.valor),
        unidad: String(r.unidad),
        periodo: String(r.periodo),
        base_comparativa: String(r.base_comparativa ?? ''),
        fuente_url: String(r.fuente_url),
        validado_en_codigo: Boolean(r.validado_en_codigo),
        motivo_invalidacion: typeof r.motivo_invalidacion === 'string' ? r.motivo_invalidacion : null,
      }));

      const enc = (execution.encuadre ?? {}) as Record<string, unknown>;
      const docsInaccesibles = Array.isArray(enc.documentos_inaccesibles)
        ? enc.documentos_inaccesibles.filter((d): d is string => typeof d === 'string' && d.trim().length > 0)
        : [];
      const docInacc = Boolean(enc.documento_clave_inaccesible)
        || docsInaccesibles.length > 0
        || fuentesRows.some((f) => f.clase === 'fuente_primaria' && f.http_status !== 200);

      const controles: ControlesResult | null =
        libroRows.length > 0 || hallazgosRows.length > 0 || fuentesRows.length > 0
          ? {
              libro: libroRows,
              cifras: cifrasRows,
              fuentes: fuentesRows,
              hallazgos: hallazgosRows,
              documentoClaveInaccesible: docInacc,
              documentosInaccesibles: docsInaccesibles,
              etiquetaRecomendada: docInacc ? 'Informe' : 'Informe verificado',
              sinHallazgos: execution.estado === 'sin_hallazgos',
              motivoSinHallazgos: execution.motivo_cierre,
              erroresControl: execution.errores ?? [],
            }
          : null;

      return {
        execution,
        afirmaciones: (afRes.data ?? []).map((a) => ({
          id: String(a.afirmacion_id),
          texto: String(a.texto),
          tipo: a.tipo as AnalistaOutput['afirmaciones'][number]['tipo'],
          cita_corta: typeof a.cita_corta === 'string' ? a.cita_corta : null,
          verificable_con: String(a.verificable_con),
        })),
        controles,
        borradores: (borRes.data ?? []) as unknown as StoredBorradorRecord[],
        auditorias: (audRes.data ?? []) as unknown as StoredAuditoriaRecord[],
        notas_humanas: (notasRes.data ?? []) as unknown as StoredNotaHumanaRecord[],
      };
    },

    async saveAfirmaciones(ejecucionId, afirmaciones, meta) {
      const { error: delError } = await db.from('pipeline_afirmaciones').delete().eq('ejecucion_id', ejecucionId);
      if (delError) throw new Error(`pipeline_clear_afirmaciones_failed: ${delError.message}`);
      if (afirmaciones.length === 0) return;
      const { error } = await db.from('pipeline_afirmaciones').insert(
        afirmaciones.map((a) => ({
          ejecucion_id: ejecucionId,
          afirmacion_id: a.id,
          texto: a.texto,
          tipo: a.tipo,
          cita_corta: a.cita_corta,
          verificable_con: a.verificable_con,
          modelo: meta.modelo,
          prompt_version: meta.promptVersion,
        })),
      );
      if (error) throw new Error(`pipeline_save_afirmaciones_failed: ${error.message}`);
    },

    async saveVerificationArtifacts(ejecucionId, controles, meta) {
      for (const table of ['pipeline_libro', 'pipeline_hallazgos', 'pipeline_fuentes', 'pipeline_cifras'] as const) {
        const { error: delErr } = await db.from(table).delete().eq('ejecucion_id', ejecucionId);
        if (delErr) throw new Error(`pipeline_clear_${table}_failed: ${delErr.message}`);
      }
      if (controles.libro.length > 0) {
        const { error } = await db.from('pipeline_libro').insert(
          controles.libro.map((l) => ({
            ejecucion_id: ejecucionId,
            afirmacion_id: l.afirmacion_id,
            fuente_url: l.evidencia.fuente_url,
            ubicacion: l.evidencia.ubicacion,
            cita_corta: l.evidencia.cita_corta,
            dato: l.evidencia.dato,
            estado: l.estado,
            nota: l.nota,
            validado_en_codigo: l.validado_en_codigo,
            motivo_invalidacion: l.motivo_invalidacion,
            modelo: meta.modelo,
            prompt_version: meta.promptVersion,
          })),
        );
        if (error) throw new Error(`pipeline_save_libro_failed: ${error.message}`);
      }
      if (controles.hallazgos.length > 0) {
        const { error } = await db.from('pipeline_hallazgos').insert(
          controles.hallazgos.map((h) => ({
            ejecucion_id: ejecucionId,
            tipo: h.tipo,
            afirmacion_id: h.afirmacion_id,
            dato_correcto: h.dato_correcto,
            fuente_url: h.fuente_url,
            gravedad: h.gravedad,
            validado_en_codigo: h.validado_en_codigo,
            motivo_invalidacion: h.motivo_invalidacion,
            modelo: meta.modelo,
            prompt_version: meta.promptVersion,
          })),
        );
        if (error) throw new Error(`pipeline_save_hallazgos_failed: ${error.message}`);
      }
      if (controles.fuentes.length > 0) {
        const { error } = await db.from('pipeline_fuentes').insert(
          controles.fuentes.map((f) => ({
            ejecucion_id: ejecucionId,
            url: f.url,
            clase: f.clase,
            organismo: f.organismo,
            fecha_documento: f.fecha_documento,
            publicado_segun_medio: f.publicado_segun_medio,
            visto_por_sistema: f.visto_por_sistema,
            publicado_verificado: f.publicado_verificado,
            http_status: f.http_status,
            dominio_plausible: f.dominio_plausible,
          })),
        );
        if (error) throw new Error(`pipeline_save_fuentes_failed: ${error.message}`);
      }
      if (controles.cifras.length > 0) {
        const { error } = await db.from('pipeline_cifras').insert(
          controles.cifras.map((c) => ({
            ejecucion_id: ejecucionId,
            valor: c.valor,
            unidad: c.unidad,
            periodo: c.periodo,
            base_comparativa: c.base_comparativa,
            fuente_url: c.fuente_url,
            validado_en_codigo: c.validado_en_codigo,
            motivo_invalidacion: c.motivo_invalidacion,
          })),
        );
        if (error) throw new Error(`pipeline_save_cifras_failed: ${error.message}`);
      }
    },

    async saveBorradorVersion(ejecucionId, version, borrador: RedactorDraft, meta): Promise<StoredBorradorRecord> {
      const { data, error } = await db
        .from('pipeline_borradores')
        .insert({
          ejecucion_id: ejecucionId,
          version,
          formato: borrador.formato,
          titulo: borrador.titulo,
          bajada: borrador.bajada,
          parrafos: borrador.parrafos,
          modelo: meta.modelo,
          prompt_version: meta.promptVersion,
        })
        .select('id,version,formato,titulo,bajada,parrafos,modelo,prompt_version,creado_en')
        .single();
      if (error || !data) throw new Error('pipeline_save_borrador_failed');
      return data as unknown as StoredBorradorRecord;
    },

    async saveAuditoria(ejecucionId, borradorId, ciclo, auditor: AuditorOutput, meta): Promise<StoredAuditoriaRecord> {
      const { data, error } = await db
        .from('pipeline_auditorias')
        .insert({
          ejecucion_id: ejecucionId,
          borrador_id: borradorId,
          ciclo,
          veredicto: auditor.veredicto,
          puntajes: auditor.puntajes,
          problemas: auditor.problemas,
          objeciones_fuertes: auditor.objeciones_fuertes,
          instrucciones_correccion: auditor.instrucciones_correccion,
          resumen_para_dueno: auditor.resumen_para_dueno,
          modelo: meta.modelo,
          prompt_version: meta.promptVersion,
        })
        .select('id,borrador_id,ciclo,veredicto,puntajes,problemas,objeciones_fuertes,instrucciones_correccion,resumen_para_dueno,modelo,prompt_version,creado_en')
        .single();
      if (error || !data) throw new Error('pipeline_save_auditoria_failed');
      return data as unknown as StoredAuditoriaRecord;
    },

    async addHumanNote(ejecucionId, entry): Promise<StoredNotaHumanaRecord> {
      const { data, error } = await db
        .from('pipeline_notas_humanas')
        .insert({
          ejecucion_id: ejecucionId,
          autor: entry.autor,
          decision: entry.decision,
          nota: entry.nota,
        })
        .select('id,autor,decision,nota,creado_en')
        .single();
      if (error || !data) throw new Error('pipeline_save_human_note_failed');
      return data as unknown as StoredNotaHumanaRecord;
    },
  };
}
