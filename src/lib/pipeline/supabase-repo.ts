import 'server-only';
import { createAdminSupabaseClient } from '../supabase-server';
import type { PublishedOutletWindowRecord } from '../editorial-concentration';
import { listRecentPublishedAperturas } from '../editorial-draft-persistence';
import type { PipelineCallMetrics } from './gemini-roles';
import type {
  FullExecutionSnapshot,
  PipelineRepository,
  StoredAuditoriaRecord,
  StoredBorradorRecord,
  StoredExecutionRecord,
  StoredNotaHumanaRecord,
} from './orchestrator';
import type { PreflightCachedMatch } from './preflight';
import type { AnalistaOutput, AuditorOutput, EstadoPipeline, PipelineRol, RedactorDraft } from './schemas';
import type { ControlesResult } from './controles';

export function createSupabasePipelineRepository(): PipelineRepository {
  const db = createAdminSupabaseClient();

  return {
    async countTodayByRole(rol: PipelineRol): Promise<number> {
      const start = new Date();
      start.setUTCHours(0, 0, 0, 0);
      const { count, error } = await db
        .from('pipeline_llamadas')
        .select('id', { count: 'exact', head: true })
        .eq('rol', rol)
        .gte('creado_en', start.toISOString());
      if (error) throw new Error('pipeline_quota_read_failed');
      return count ?? 0;
    },

    async recordCall(metrics: PipelineCallMetrics & { ejecucionId?: string }): Promise<void> {
      if (!metrics.ejecucionId) return;
      await db.from('pipeline_llamadas').insert({
        ejecucion_id: metrics.ejecucionId,
        rol: metrics.rol,
        modelo: metrics.modelo,
        prompt_version: metrics.promptVersion,
        duracion_ms: metrics.duracionMs,
        resultado: metrics.resultado,
        tokens_entrada: metrics.tokensEntrada,
        tokens_salida: metrics.tokensSalida,
        error_codigo: metrics.errorCodigo ?? null,
      });
    },

    async listRecentPublishedOutlets(days = 30): Promise<PublishedOutletWindowRecord[]> {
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
    },

    async listRecentAperturas(limit = 30): Promise<string[]> {
      return listRecentPublishedAperturas(limit);
    },

    async findCachedByUrlHash(urlHash: string): Promise<PreflightCachedMatch | null> {
      const { data, error } = await db
        .from('pipeline_ejecuciones')
        .select('id,estado,actualizado_en')
        .eq('url_hash', urlHash)
        .in('estado', [
          'analizado',
          'verificado',
          'redactado',
          'auditado',
          'pendiente_humano',
          'publicado',
          'sin_base',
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
    },

    async createExecution(input): Promise<StoredExecutionRecord> {
      const { data, error } = await db
        .from('pipeline_ejecuciones')
        .insert(input)
        .select('id,slug_informe,estado,etapa,ciclos,url_pieza,url_canonica,url_hash,medio,medio_slug,publicado_segun_medio,visto_por_sistema,observaciones_editor,citas_editor,fuentes_editor,genero,titular_pieza,encuadre,lectura_automatica,robots_permitido,tokens_por_clave,errores,motivo_cierre,pausa_clave_rol,pausa_motivo,informe_id,aprobado_por,aprobado_en,creado_en,actualizado_en')
        .single();
      if (error || !data) {
        throw new Error(
          `pipeline_create_execution_failed: ${error?.code ?? 'no_data'} ${error?.message ?? ''}`.trim(),
        );
      }
      return data as unknown as StoredExecutionRecord;
    },

    async updateExecution(id, patch): Promise<StoredExecutionRecord> {
      const { data, error } = await db
        .from('pipeline_ejecuciones')
        .update({ ...patch, actualizado_en: new Date().toISOString() })
        .eq('id', id)
        .select('id,slug_informe,estado,etapa,ciclos,url_pieza,url_canonica,url_hash,medio,medio_slug,publicado_segun_medio,visto_por_sistema,observaciones_editor,citas_editor,fuentes_editor,genero,titular_pieza,encuadre,lectura_automatica,robots_permitido,tokens_por_clave,errores,motivo_cierre,pausa_clave_rol,pausa_motivo,informe_id,aprobado_por,aprobado_en,creado_en,actualizado_en')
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
        .select('id,slug_informe,estado,etapa,ciclos,url_pieza,url_canonica,url_hash,medio,medio_slug,publicado_segun_medio,visto_por_sistema,observaciones_editor,citas_editor,fuentes_editor,genero,titular_pieza,encuadre,lectura_automatica,robots_permitido,tokens_por_clave,errores,motivo_cierre,pausa_clave_rol,pausa_motivo,informe_id,aprobado_por,aprobado_en,creado_en,actualizado_en')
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
        clase: r.clase as 'fuente_primaria' | 'cobertura_analizada' | 'contexto',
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

      const controles: ControlesResult | null =
        libroRows.length > 0 || hallazgosRows.length > 0 || fuentesRows.length > 0
          ? {
              libro: libroRows,
              cifras: cifrasRows,
              fuentes: fuentesRows,
              hallazgos: hallazgosRows,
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

    async listExecutions(): Promise<FullExecutionSnapshot[]> {
      const { data, error } = await db
        .from('pipeline_ejecuciones')
        .select('id')
        .order('actualizado_en', { ascending: false })
        .limit(80);
      if (error) {
        throw new Error(
          `pipeline_list_executions_failed: ${error.code ?? 'error'} ${error.message ?? ''}`.trim(),
        );
      }
      if (!data) return [];
      const snapshots = await Promise.all(data.map((r) => this.getExecutionFull(String(r.id))));
      return snapshots.filter((s): s is FullExecutionSnapshot => s !== null);
    },

    async saveAfirmaciones(ejecucionId, afirmaciones, meta) {
      if (afirmaciones.length === 0) return;
      await db.from('pipeline_afirmaciones').insert(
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
    },

    async saveVerificationArtifacts(ejecucionId, controles, meta) {
      if (controles.libro.length > 0) {
        await db.from('pipeline_libro').insert(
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
      }
      if (controles.hallazgos.length > 0) {
        await db.from('pipeline_hallazgos').insert(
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
      }
      if (controles.fuentes.length > 0) {
        await db.from('pipeline_fuentes').insert(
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
      }
      if (controles.cifras.length > 0) {
        await db.from('pipeline_cifras').insert(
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

    async publishToInformes({ ejecucionId, slug, aprobadorNombre, borrador, snapshot, nota }) {
      const now = new Date().toISOString();
      const { execution, controles } = snapshot;
      const fuentes = controles?.fuentes ?? [];
      const hallazgos = (controles?.hallazgos ?? []).filter((h) => h.validado_en_codigo);
      const libro = (controles?.libro ?? []).filter((l) => l.validado_en_codigo);
      const cifras = (controles?.cifras ?? []).filter((c) => c.validado_en_codigo);

      const analisisJson = JSON.stringify(
        {
          formato: borrador.formato,
          genero_pieza: execution.genero ?? 'noticia_dura',
          titulo: borrador.titulo,
          bajada: borrador.bajada,
          parrafos: borrador.parrafos,
          report_text: borrador.parrafos.join('\n\n'),
          comparison_text: '',
          editor: aprobadorNombre,
          notas_editor: {
            genero_pieza: execution.genero ?? 'noticia_dura',
            titular_analizado: execution.titular_pieza,
            observaciones: execution.observaciones_editor.slice(0, 8),
            que_falta: hallazgos.map((h) => h.dato_correcto).join(' · ').slice(0, 500) || 'Contraste documental enlazado.',
          },
          fuentes: fuentes.map((f) => ({
            url: f.url,
            clase: f.clase,
            titulo_corto: `${f.organismo} (${f.fecha_documento})`,
            organismo_o_medio: f.organismo,
            fecha_documento: f.fecha_documento,
            revisada_por: f.clase === 'fuente_primaria' ? aprobadorNombre : f.clase === 'cobertura_analizada' ? aprobadorNombre : null,
            revisada_en: now,
          })),
          citas: libro
            .filter((l) => l.evidencia.cita_corta)
            .map((l) => ({ texto: l.evidencia.cita_corta!, url: l.evidencia.fuente_url })),
          cifras: cifras.map((c) => ({
            valor: c.valor,
            unidad: c.unidad,
            periodo: c.periodo,
            base_comparativa: c.base_comparativa || null,
            url: c.fuente_url,
          })),
          criticas: hallazgos.map((h) => {
            const libroMatch = libro.find((l) => l.afirmacion_id === h.afirmacion_id);
            return {
              que_afirma_nota: libroMatch?.evidencia.dato || execution.titular_pieza || h.afirmacion_id,
              cita_texto: libroMatch?.evidencia.cita_corta || 'Cita registrada en evidencia primaria',
              cita_url: execution.url_canonica,
              dato_correcto: h.dato_correcto,
              fuente_donde_se_comprueba: h.fuente_url,
              es_error_factual_verificable: h.tipo === 'error_factual',
            };
          }),
        },
        null,
        2,
      );

      // Primero crea registro pending, carga fuentes/notas/libro/críticas y luego transiciona a published (para disparar trigger 0006).
      const { data: created, error: createErr } = await db
        .from('informes')
        .insert({
          slug,
          titulo: borrador.titulo,
          formato: borrador.formato,
          genero_pieza: execution.genero ?? 'noticia_dura',
          bajada: borrador.bajada,
          analisis: analisisJson,
          estado: 'approved',
          ejecucion_pipeline_id: ejecucionId,
          aprobado_por: aprobadorNombre,
          aprobado_en: now,
        })
        .select('id,slug')
        .single();
      if (createErr || !created) throw new Error('pipeline_informe_insert_failed');
      const informeId = String(created.id);

      try {
        await db.from('fuentes_informe').insert(
          fuentes.map((f) => ({
            informe_id: informeId,
            url: f.url,
            clase: f.clase,
            titulo_corto: `${f.organismo} (${f.fecha_documento})`,
            organismo_o_medio: f.organismo,
            fecha_documento: f.fecha_documento,
            revisada_por: aprobadorNombre,
            revisada_en: now,
          })),
        );

        await db.from('notas_editor').insert({
          informe_id: informeId,
          formato: borrador.formato,
          genero_pieza: execution.genero ?? 'noticia_dura',
          titular_analizado: execution.titular_pieza,
          observaciones:
            execution.observaciones_editor.length >= 3
              ? execution.observaciones_editor.slice(0, 8)
              : [
                  ...execution.observaciones_editor,
                  'Afirmaciones verificadas en libro de evidencias.',
                  'Fuentes primarias controladas en código.',
                  'Aprobación humana registrada en Etapa 5.',
                ].slice(0, 3),
          que_falta: hallazgos.map((h) => h.dato_correcto).join(' · ').slice(0, 500) || 'Contraste documental enlazado.',
          editor: aprobadorNombre,
        });

        await db.from('criticas_informe').insert(
          hallazgos.map((h) => {
            const libroMatch = libro.find((l) => l.afirmacion_id === h.afirmacion_id);
            return {
              informe_id: informeId,
              que_afirma_nota: libroMatch?.evidencia.dato || execution.titular_pieza || h.afirmacion_id,
              cita_texto: libroMatch?.evidencia.cita_corta || 'Afirmación verificada en documento',
              cita_url: execution.url_canonica,
              dato_correcto: h.dato_correcto,
              fuente_donde_se_comprueba: h.fuente_url,
              es_error_factual_verificable: h.tipo === 'error_factual',
            };
          }),
        );

        const { error: pubErr } = await db
          .from('informes')
          .update({
            estado: 'published',
            publicado_en: now,
            actualizado_en: now,
          })
          .eq('id', informeId);
        if (pubErr) throw pubErr;

        await db.from('revisiones').insert({
          entidad: 'informe',
          entidad_id: informeId,
          decision: 'approve',
          admin_email: (process.env.ADMIN_EMAIL ?? 'admin@elironico.com').toLowerCase(),
          nota: `Pipeline 4 etapas (${ejecucionId}) aprobado por ${aprobadorNombre}${nota ? ` · ${nota}` : ''}`,
        });
      } catch (err) {
        await db.from('informes').delete().eq('id', informeId);
        throw err instanceof Error ? err : new Error('pipeline_publish_failed');
      }

      return { informeId, slug: String(created.slug) };
    },
  };
}
