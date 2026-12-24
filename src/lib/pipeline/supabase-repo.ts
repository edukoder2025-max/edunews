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
import type { EstadoPipeline, PipelineRol } from './schemas';
import { createPipelineSharedRepo, EXECUTION_SELECT_COLS } from './supabase-repo-core';

export function createSupabasePipelineRepository(): PipelineRepository {
  const db = createAdminSupabaseClient();
  const shared = createPipelineSharedRepo(db);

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
        .select(EXECUTION_SELECT_COLS)
        .single();
      if (error || !data) {
        throw new Error(
          `pipeline_create_execution_failed: ${error?.code ?? 'no_data'} ${error?.message ?? ''}`.trim(),
        );
      }
      return data as unknown as StoredExecutionRecord;
    },

    updateExecution: shared.updateExecution,
    getExecutionFull: shared.getExecutionFull,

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
      const snapshots = await Promise.all(data.map((r) => shared.getExecutionFull(String(r.id))));
      return snapshots.filter((s): s is FullExecutionSnapshot => s !== null);
    },

    saveAfirmaciones: shared.saveAfirmaciones,
    saveVerificationArtifacts: shared.saveVerificationArtifacts,
    saveBorradorVersion: shared.saveBorradorVersion,
    saveAuditoria: shared.saveAuditoria,
    addHumanNote: shared.addHumanNote,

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
