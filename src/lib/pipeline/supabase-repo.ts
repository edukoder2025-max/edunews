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
import {
  createPipelineSharedRepo,
  EXECUTION_SELECT_COLS,
  findCachedByUrlHashFromClient,
  listRecentPublishedOutletsFromClient,
} from './supabase-repo-core';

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
      return listRecentPublishedOutletsFromClient(db, days);
    },

    async listRecentAperturas(limit = 30): Promise<string[]> {
      return listRecentPublishedAperturas(limit);
    },

    async findCachedByUrlHash(urlHash: string): Promise<PreflightCachedMatch | null> {
      return findCachedByUrlHashFromClient(db, urlHash);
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
      const rawFuentes = controles?.fuentes ?? [];
      const hallazgos = (controles?.hallazgos ?? []).filter((h) => h.validado_en_codigo);
      const libro = (controles?.libro ?? []).filter((l) => l.validado_en_codigo);
      const cifras = (controles?.cifras ?? []).filter((c) => c.validado_en_codigo);

      // Garantiza que la pieza auditada siempre figure en la ficha de fuentes con URL, medio, fecha y titular exacto.
      const hasCoverageInFuentes = rawFuentes.some(
        (f) => f.clase === 'cobertura_analizada' && (f.url === execution.url_canonica || f.url === execution.url_pieza),
      );
      const fuentes = hasCoverageInFuentes
        ? rawFuentes
        : [
            ...rawFuentes,
            {
              url: execution.url_canonica,
              clase: 'cobertura_analizada' as const,
              organismo: execution.medio,
              fecha_documento: execution.publicado_segun_medio,
              http_status: 200,
              dominio_plausible: true,
              visto_por_sistema: execution.visto_por_sistema,
              publicado_segun_medio: execution.publicado_segun_medio,
              publicado_verificado: null,
            },
          ];

      // La sección "Qué quedó afuera" solo se nutre de omisiones verificadas reales.
      const omisionesVerificadas = hallazgos
        .filter((h) => h.tipo === 'omision_relevante')
        .map((h) => h.dato_correcto.trim())
        .filter(Boolean);
      const queFaltaVerificado = omisionesVerificadas.join(' · ').slice(0, 500);

      const analisisJson = JSON.stringify(
        {
          format_version: 'pipeline-4-etapas',
          formato: borrador.formato,
          etiqueta_editorial:
            borrador.formato === 'nota_breve'
              ? 'Nota breve'
              : (controles?.etiquetaRecomendada ?? 'Informe verificado'),
          documento_clave_inaccesible: controles?.documentoClaveInaccesible ?? false,
          ...(controles?.documentosInaccesibles.length
            ? { documentos_inaccesibles: controles.documentosInaccesibles }
            : {}),
          genero_pieza: execution.genero ?? 'noticia_dura',
          titulo: borrador.titulo,
          bajada: borrador.bajada,
          ...(execution.meta_descripcion ? { meta_descripcion: execution.meta_descripcion } : {}),
          ...(execution.derecho_a_replica ? { derecho_a_replica: execution.derecho_a_replica } : {}),
          ...(Array.isArray((execution.encuadre as Record<string, unknown> | null)?.tabla_contraste)
            ? { tabla_contraste: (execution.encuadre as Record<string, unknown>).tabla_contraste }
            : {}),
          omisiones_verificadas: omisionesVerificadas,
          parrafos: borrador.parrafos,
          report_text: borrador.parrafos.join('\n\n'),
          comparison_text: '',
          editor: aprobadorNombre,
          notas_editor: {
            genero_pieza: execution.genero ?? 'noticia_dura',
            titular_analizado: execution.titular_pieza,
            observaciones: execution.observaciones_editor.slice(0, 8),
            que_falta: queFaltaVerificado,
          },
          fuentes: fuentes.map((f) => ({
            url: f.url,
            clase: f.clase,
            titulo_corto:
              f.clase === 'cobertura_analizada' && execution.titular_pieza
                ? execution.titular_pieza
                : `${f.organismo} (${f.fecha_documento})`,
            organismo_o_medio: f.organismo,
            fecha_documento: f.fecha_documento,
            revisada_por:
              f.clase === 'fuente_primaria' || f.clase === 'cobertura_analizada'
                ? aprobadorNombre
                : f.clase === 'fuente_declarativa'
                  ? aprobadorNombre
                  : null,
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
            const afMatch = snapshot.afirmaciones.find((a) => a.id === h.afirmacion_id);
            const citaPieza = h.cita_pieza?.trim() || afMatch?.cita_corta?.trim() || libroMatch?.evidencia.cita_corta?.trim() || '';
            return {
              que_afirma_nota: libroMatch?.evidencia.dato || execution.titular_pieza || h.afirmacion_id,
              cita_texto: citaPieza || (execution.titular_pieza ?? '').split(/\s+/u).slice(0, 12).join(' '),
              cita_url: execution.url_canonica,
              dato_correcto: h.dato_correcto,
              fuente_donde_se_comprueba: h.fuente_url,
              es_error_factual_verificable: h.tipo === 'error_factual',
              es_cita_de_tercero: Boolean(h.es_cita_de_tercero),
              medio_la_hace_suya: Boolean(h.medio_la_hace_suya),
              es_reparo_nomenclatura: Boolean(h.es_reparo_nomenclatura),
              taxonomia_emisor_verificada: Boolean(h.taxonomia_emisor_verificada),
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
            titulo_corto:
              f.clase === 'cobertura_analizada' && execution.titular_pieza
                ? execution.titular_pieza
                : `${f.organismo} (${f.fecha_documento})`,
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
          que_falta: queFaltaVerificado || 'Sin omisiones verificadas.',
          editor: aprobadorNombre,
        });

        await db.from('criticas_informe').insert(
          hallazgos.map((h) => {
            const libroMatch = libro.find((l) => l.afirmacion_id === h.afirmacion_id);
            const afMatch = snapshot.afirmaciones.find((a) => a.id === h.afirmacion_id);
            const citaPieza = h.cita_pieza?.trim() || afMatch?.cita_corta?.trim() || libroMatch?.evidencia.cita_corta?.trim() || '';
            return {
              informe_id: informeId,
              que_afirma_nota: libroMatch?.evidencia.dato || execution.titular_pieza || h.afirmacion_id,
              cita_texto: citaPieza || (execution.titular_pieza ?? '').split(/\s+/u).slice(0, 12).join(' '),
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
