import { existsSync, readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { createClient, type SupabaseClient } from '@supabase/supabase-js';
import { computeOutletDistribution } from '../src/lib/editorial-concentration';
import {
  buildWeeklyNewsletterDraft,
  evaluateWeeklyBalance,
  runSiteHealthAudit,
  scanPublishedCorrections,
} from '../src/lib/editorial-operations';
import { validarBorrador, extraerApertura, type Borrador, type NotasParaValidar } from '../src/lib/editorial-validator';
import {
  approveCandidateExecution,
  enqueuePipelineTopic,
  type FullExecutionSnapshot,
  type PipelineRepository,
  type StoredExecutionRecord,
} from '../src/lib/pipeline/orchestrator';
import { CURATED_OUTLETS } from '../src/lib/pipeline/preflight';
import {
  createExecutionFromClient,
  createPipelineSharedRepo,
  EXECUTION_SELECT_COLS,
  findCachedByUrlHashFromClient,
  listRecentPublishedOutletsFromClient,
} from '../src/lib/pipeline/supabase-repo-core';
import { validateAndApplyWorkerResult } from '../src/lib/pipeline/worker-submit';

function loadLocalEnvIfNeeded(): void {
  const candidates = ['.env.local', '.env'];
  for (const rel of candidates) {
    const abs = resolve(process.cwd(), rel);
    if (!existsSync(abs)) continue;
    const raw = readFileSync(abs, 'utf8');
    for (const line of raw.split(/\r?\n/)) {
      const trimmed = line.trim();
      if (!trimmed || trimmed.startsWith('#')) continue;
      const eq = trimmed.indexOf('=');
      if (eq < 1) continue;
      const key = trimmed.slice(0, eq).trim();
      let val = trimmed.slice(eq + 1).trim();
      if ((val.startsWith('"') && val.endsWith('"')) || (val.startsWith("'") && val.endsWith("'"))) {
        val = val.slice(1, -1);
      }
      if (!process.env[key]) {
        process.env[key] = val;
      }
    }
  }
}

function getSupabaseClient(): SupabaseClient {
  loadLocalEnvIfNeeded();
  const url = process.env.SUPABASE_URL || process.env.NEXT_PUBLIC_SUPABASE_URL || '';
  const key = process.env.SUPABASE_SERVICE_ROLE_KEY || '';
  if (!url || !key) {
    throw new Error(
      'Faltan SUPABASE_URL y/o SUPABASE_SERVICE_ROLE_KEY en el entorno (o en .env.local).',
    );
  }
  return createClient(url, key, { auth: { persistSession: false, autoRefreshToken: false } });
}

function createWorkerRepo(db: SupabaseClient): PipelineRepository {
  const shared = createPipelineSharedRepo(db);
  return {
    async countTodayByRole() {
      return 0;
    },
    async recordCall() {},
    async listRecentPublishedOutlets(days = 30) {
      return listRecentPublishedOutletsFromClient(db, days);
    },
    async listRecentAperturas(limit = 30): Promise<string[]> {
      const { data } = await db
        .from('informes')
        .select('bajada,analisis')
        .eq('estado', 'published')
        .order('publicado_en', { ascending: false })
        .limit(limit);
      const out: string[] = [];
      for (const row of data ?? []) {
        if (typeof row.bajada === 'string' && row.bajada.trim()) {
          out.push(extraerApertura(row.bajada));
        }
      }
      return out;
    },
    async findCachedByUrlHash(urlHash: string) {
      return findCachedByUrlHashFromClient(db, urlHash);
    },
    async createExecution(input): Promise<StoredExecutionRecord> {
      return createExecutionFromClient(db, input);
    },
    updateExecution: shared.updateExecution,
    getExecutionFull: shared.getExecutionFull,
    async listExecutions(): Promise<FullExecutionSnapshot[]> {
      const { data } = await db
        .from('pipeline_ejecuciones')
        .select('id')
        .order('actualizado_en', { ascending: false })
        .limit(80);
      if (!data) return [];
      const res = await Promise.all(data.map((r) => shared.getExecutionFull(String(r.id))));
      return res.filter((s): s is FullExecutionSnapshot => s !== null);
    },
    saveAfirmaciones: shared.saveAfirmaciones,
    saveVerificationArtifacts: shared.saveVerificationArtifacts,
    saveBorradorVersion: shared.saveBorradorVersion,
    saveAuditoria: shared.saveAuditoria,
    addHumanNote: shared.addHumanNote,
    async publishToInformes() {
      throw new Error('La publicación en /informes requiere aprobación humana nominal desde /admin.');
    },
  };
}

async function cmdOutlets(db: SupabaseClient): Promise<void> {
  const twoWeeksCutoff = new Date(Date.now() - 14 * 24 * 60 * 60 * 1000).toISOString();
  const [{ data: queuedRows, error: qErr }, { data: recentPubs }] = await Promise.all([
    db
      .from('pipeline_ejecuciones')
      .select('id,estado,medio,url_canonica,titular_pieza,encuadre,puntaje_radar,creado_en')
      .in('estado', [
        'candidata',
        'aprobada_por_humano',
        'tema_cargado',
        'fuente_no_localizada',
        'pendiente_humano',
        'necesita_humano',
      ])
      .order('creado_en', { ascending: false })
      .limit(60),
    db
      .from('informes')
      .select('slug,titulo,publicado_en')
      .eq('estado', 'published')
      .gte('publicado_en', twoWeeksCutoff)
      .order('publicado_en', { ascending: false })
      .limit(30),
  ]);
  if (qErr) {
    throw new Error(`Error consultando medios/cola en Supabase: ${qErr.message}`);
  }
  const recent = await listRecentPublishedOutletsFromClient(db, 30);
  const distribution = computeOutletDistribution(recent);

  console.log(
    JSON.stringify(
      {
        curatedOutlets: CURATED_OUTLETS.map((o) => ({
          name: o.name,
          slug: o.slug,
          country: o.country,
          url: o.url,
          host: o.host,
        })),
        concentration30d: distribution,
        recentTopics14d: (recentPubs ?? []).map((p) => ({
          slug: p.slug,
          titulo: p.titulo,
          publicado_en: p.publicado_en,
        })),
        activeQueueOrReview: (queuedRows ?? []).map((r) => ({
          id: r.id,
          estado: r.estado,
          medio: r.medio,
          url_canonica: r.url_canonica,
          titular_pieza: r.titular_pieza,
          origen: (r.encuadre as Record<string, unknown>)?.origen ?? 'manual',
          lote_fecha: (r.encuadre as Record<string, unknown>)?.lote_fecha ?? null,
        })),
      },
      null,
      2,
    ),
  );
}

async function cmdList(db: SupabaseClient): Promise<void> {
  // Tarea 2 opera ÚNICAMENTE sobre candidatas aprobadas por humano, encargos manuales o devoluciones humanas.
  const { data, error } = await db
    .from('pipeline_ejecuciones')
    .select(EXECUTION_SELECT_COLS)
    .in('estado', ['aprobada_por_humano', 'tema_cargado', 'necesita_humano'])
    .order('actualizado_en', { ascending: true })
    .limit(40);
  if (error) throw new Error(`Error consultando cola: ${error.message}`);

  const shared = createPipelineSharedRepo(db);
  const items = await Promise.all((data ?? []).map((row) => shared.getExecutionFull(String(row.id))));

  const clean = items
    .filter((item): item is NonNullable<typeof item> => Boolean(item))
    .map((item) => {
      const enc = (item.execution.encuadre ?? {}) as Record<string, unknown>;
      return {
        ejecucionId: item.execution.id,
        estado: item.execution.estado,
        origen: typeof enc.origen === 'string' ? enc.origen : 'manual',
        lote_fecha: typeof enc.lote_fecha === 'string' ? enc.lote_fecha : null,
        motivo_seleccion: typeof enc.motivo_seleccion === 'string' ? enc.motivo_seleccion : null,
        prioridad: enc.prioridad === 'alta' ? 'alta' : 'normal',
        medio: item.execution.medio,
        url_canonica: item.execution.url_canonica,
        publicado_segun_medio: item.execution.publicado_segun_medio,
        version_vista: item.execution.version_vista ?? item.execution.visto_por_sistema,
        titular_pieza: item.execution.titular_pieza,
        genero: item.execution.genero,
        puntaje_radar: item.execution.puntaje_radar ?? null,
        hipotesis_neutral: item.execution.hipotesis_neutral ?? null,
        riesgos: item.execution.riesgos ?? [],
        afirmaciones: item.afirmaciones,
        enfoque_profesional: Array.isArray(enc.enfoque_profesional) ? enc.enfoque_profesional : [],
        observaciones_editor: item.execution.observaciones_editor,
        citas_editor: item.execution.citas_editor,
        fuentes_editor: item.execution.fuentes_editor,
        notas_humanas: item.notas_humanas,
      };
    });

  console.log(JSON.stringify({ total: clean.length, cola: clean }, null, 2));
}

async function cmdShow(db: SupabaseClient, id: string): Promise<void> {
  const shared = createPipelineSharedRepo(db);
  const snap = await shared.getExecutionFull(id);
  if (!snap) {
    console.error(`No existe ejecución con ID ${id}`);
    process.exitCode = 1;
    return;
  }
  console.log(JSON.stringify(snap, null, 2));
}

async function cmdApproveCandidate(
  db: SupabaseClient,
  ejecucionId: string,
  aprobadorNombre: string,
  nota?: string,
): Promise<void> {
  const repo = createWorkerRepo(db);
  const res = await approveCandidateExecution(
    { ejecucionId, aprobadorNombre, nota },
    { repo, env: process.env },
  );
  console.log(JSON.stringify(res, null, 2));
  if (!res.ok) process.exitCode = 1;
}

async function cmdEnqueue(db: SupabaseClient, jsonPath: string): Promise<void> {
  const raw = readFileSync(resolve(process.cwd(), jsonPath), 'utf8');
  const parsed = JSON.parse(raw) as unknown;
  let rawItems: unknown[] = [];
  let descartadas: unknown[] = [];
  if (Array.isArray(parsed)) {
    rawItems = parsed;
  } else if (parsed && typeof parsed === 'object') {
    const obj = parsed as { items?: unknown; candidatas?: unknown; descartadas?: unknown };
    if (Array.isArray(obj.items)) rawItems = obj.items;
    else if (Array.isArray(obj.candidatas)) rawItems = obj.candidatas;
    else if ('url' in obj) rawItems = [parsed];
    if (Array.isArray(obj.descartadas)) descartadas = obj.descartadas;
  }

  if (rawItems.length > 5) {
    throw new Error(`El Radar admite entre 0 y 5 candidatas por lote (recibidas: ${rawItems.length}).`);
  }

  const repo = createWorkerRepo(db);
  const results: Array<{
    url: string;
    ok: boolean;
    cachedHit: boolean;
    ejecucionId: string | null;
    estado: string | null;
    error?: string;
    warnings: string[];
  }> = [];

  for (const item of rawItems) {
    const itemPayload =
      item && typeof item === 'object' && !Array.isArray(item) && descartadas.length > 0
        ? { ...(item as Record<string, unknown>), descartadas_lote: descartadas }
        : item;
    const out = await enqueuePipelineTopic(itemPayload, { repo, env: process.env });
    results.push({
      url: out.execution?.url_canonica ?? String((item as { url?: unknown })?.url ?? ''),
      ok: out.ok,
      cachedHit: Boolean(out.cachedHit),
      ejecucionId: out.execution?.id ?? null,
      estado: out.execution?.estado ?? null,
      ...(out.error ? { error: out.error } : {}),
      warnings: out.warnings,
    });
  }

  // Registrar el lote y la lista de descartadas en editorial_operaciones para trazabilidad en /admin.
  const todayIso = new Date().toISOString().slice(0, 10);
  await db.from('editorial_operaciones').insert({
    tipo: 'radar_lote',
    estado: 'pendiente_humano',
    titulo: `Radar de verificación (${todayIso}) · ${results.filter((r) => r.ok && !r.cachedHit).length} candidatas`,
    resumen: `${results.filter((r) => r.ok && !r.cachedHit).length} nuevas candidatas, ${descartadas.length} descartadas con motivo.`,
    payload: { resultados: results, descartadas },
  });

  console.log(
    JSON.stringify(
      {
        procesados: results.length,
        candidatas_nuevas: results.filter((r) => r.ok && !r.cachedHit).length,
        duplicados_omitidos: results.filter((r) => r.ok && r.cachedHit).length,
        rechazados: results.filter((r) => !r.ok).length,
        descartadas_registradas: descartadas.length,
        resultados: results,
      },
      null,
      2,
    ),
  );
  if (rawItems.length > 0 && results.every((r) => !r.ok)) {
    process.exitCode = 1;
  }
}

async function cmdApply(db: SupabaseClient, jsonPath: string, dryRun: boolean): Promise<void> {
  const raw = readFileSync(resolve(process.cwd(), jsonPath), 'utf8');
  const parsed = JSON.parse(raw) as unknown;
  const repo = createWorkerRepo(db);
  const res = await validateAndApplyWorkerResult(parsed, {
    repo,
    dryRun,
  });
  console.log(JSON.stringify(res, null, 2));
  if (!res.ok) {
    process.exitCode = 1;
  }
}

async function cmdSiteHealth(db: SupabaseClient, baseUrl?: string): Promise<void> {
  const report = await runSiteHealthAudit(db, { baseUrl });
  await db.from('editorial_operaciones').insert({
    tipo: 'salud_sitio',
    estado: 'pendiente_humano',
    titulo: `Salud del sitio · Semáforo ${report.semaforo.toUpperCase()} (${report.checkedAt.slice(0, 10)})`,
    resumen:
      report.prioritizedFixes.slice(0, 3).join(' | ')
      || 'Todas las rutas verificadas respondieron HTTP 200 sin observaciones críticas.',
    payload: report,
  });
  console.log(JSON.stringify(report, null, 2));
}

async function cmdVigia(db: SupabaseClient): Promise<void> {
  const res = await scanPublishedCorrections(db);
  await db.from('editorial_operaciones').insert({
    tipo: 'vigia_correcciones',
    estado: 'pendiente_humano',
    titulo: `Vigía de correcciones (${res.proposals.length} cambios · ${res.checkedAt.slice(0, 10)})`,
    resumen:
      res.proposals.length > 0
        ? res.proposals.map((p) => p.slug).join(', ')
        : `Se verificaron ${res.checkedCount} informes publicados en 30 días sin cambios detectados.`,
    payload: res,
  });
  console.log(JSON.stringify(res, null, 2));
}

async function cmdBalance(db: SupabaseClient): Promise<void> {
  const report = await evaluateWeeklyBalance(db);
  await db.from('editorial_operaciones').insert({
    tipo: 'equilibrio_semanal',
    estado: 'pendiente_humano',
    titulo: `Equilibrio 4 semanas · ${report.proporcionConsistenteVsHallazgos.porcentajeConHallazgos}% con hallazgos (${report.generatedAt.slice(0, 10)})`,
    resumen: report.sugerenciaProximaSemana.slice(0, 2).join(' '),
    payload: report,
  });
  console.log(JSON.stringify(report, null, 2));
}

async function cmdWeeklyDraft(db: SupabaseClient): Promise<void> {
  const draft = await buildWeeklyNewsletterDraft(db);
  await db.from('editorial_operaciones').insert({
    tipo: 'resumen_semanal',
    estado: 'pendiente_humano',
    titulo: `Resumen semanal pendiente (${draft.windowStart} a ${draft.windowEnd})`,
    resumen: `${draft.tresHallazgosConDatos.length} hallazgos · ${draft.opinionEditorial}`,
    payload: draft,
  });
  console.log(JSON.stringify(draft, null, 2));
}

async function cmdProposeActions(db: SupabaseClient, filePath: string): Promise<void> {
  const abs = resolve(process.cwd(), filePath);
  const raw = JSON.parse(readFileSync(abs, 'utf8')) as {
    proposals: Array<{
      titulo: string;
      resumen: string;
      payload: Record<string, unknown>;
      borrador_validacion?: {
        borrador: Borrador;
        notas: NotasParaValidar;
      };
    }>;
  };
  if (!Array.isArray(raw.proposals) || raw.proposals.length === 0) {
    throw new Error('Se requiere { "proposals": [ ... ] } con al menos una propuesta.');
  }

  const inserted = [];
  for (const item of raw.proposals) {
    if (item.borrador_validacion) {
      const check = validarBorrador(item.borrador_validacion.borrador, item.borrador_validacion.notas);
      if (!check.ok) {
        throw new Error(`Propuesta "${item.titulo}" no superó validarBorrador: ${check.errores.join(' | ')}`);
      }
    }
    const { data, error } = await db
      .from('editorial_operaciones')
      .insert({
        tipo: 'vigia_correcciones',
        estado: 'pendiente_humano',
        titulo: item.titulo.slice(0, 240),
        resumen: item.resumen,
        payload: item.payload,
      })
      .select('id,tipo,estado,titulo,creado_en')
      .single();
    if (error || !data) throw new Error(`No se pudo insertar propuesta: ${error?.message ?? 'unknown'}`);
    inserted.push(data);
  }
  console.log(JSON.stringify({ ok: true, appliedChanges: false, inserted }, null, 2));
}

async function main(): Promise<void> {
  const [, , subcmd, arg, arg2, arg3] = process.argv;
  if (!subcmd || ['help', '--help', '-h'].includes(subcmd)) {
    console.log(
      [
        'Uso: npx tsx scripts/antigravity-queue.ts <comando> [args]',
        'Comandos:',
        '  outlets                               Lista medios curados, cupo 40%, cobertura 14d y cola (Tarea 1)',
        '  enqueue <lote.json>                   Guarda 0..5 candidatas (candidata) y log de descartadas (Tarea 1)',
        '  approve-candidate <id> "<autor>" [n]  Pasa una candidata a aprobada_por_humano para Tarea 2',
        '  list                                  Lista SOLO piezas aprobadas_por_humano / tema_cargado / necesita_humano',
        '  show <ejecucionId>                    Muestra el detalle completo del encargo',
        '  validate <file.json>                  Valida en seco HTTP 200, citas, cifras, anacronismo, validador y Auditora',
        '  submit <file.json>                    Sube a pendiente_humano / fuente_no_localizada / sin_base / sin_hallazgos',
        '  site-health [baseUrl]                 Tarea 3: auditoría de salud solo lectura -> /admin',
        '  vigia                                 Tarea 4: vigía diaria de cambios/correcciones en 30d -> /admin',
        '  balance                               Tarea 5: equilibrio de medios, temas, gravedad y proporción -> /admin',
        '  weekly-draft                          Tarea 6: borrador resumen semanal pendiente_humano -> /admin',
        '  propose-actions <file.json>           Encola propuestas de despublicación o corrección en /admin sin aplicar',
      ].join('\n'),
    );
    return;
  }

  const db = getSupabaseClient();
  if (subcmd === 'outlets') return cmdOutlets(db);
  if (subcmd === 'enqueue') {
    if (!arg) throw new Error('Falta <file.json>');
    return cmdEnqueue(db, arg);
  }
  if (subcmd === 'approve-candidate') {
    if (!arg || !arg2) throw new Error('Uso: approve-candidate <ejecucionId> "<Nombre Humano>" [nota]');
    return cmdApproveCandidate(db, arg, arg2, arg3);
  }
  if (subcmd === 'list') return cmdList(db);
  if (subcmd === 'show') {
    if (!arg) throw new Error('Falta <ejecucionId>');
    return cmdShow(db, arg);
  }
  if (subcmd === 'validate') {
    if (!arg) throw new Error('Falta <file.json>');
    return cmdApply(db, arg, true);
  }
  if (subcmd === 'submit') {
    if (!arg) throw new Error('Falta <file.json>');
    return cmdApply(db, arg, false);
  }
  if (subcmd === 'site-health') return cmdSiteHealth(db, arg);
  if (subcmd === 'vigia') return cmdVigia(db);
  if (subcmd === 'balance') return cmdBalance(db);
  if (subcmd === 'weekly-draft') return cmdWeeklyDraft(db);
  if (subcmd === 'propose-actions') {
    if (!arg) throw new Error('Falta <file.json>');
    return cmdProposeActions(db, arg);
  }
  throw new Error(`Comando desconocido: ${subcmd}`);
}

main().catch((err) => {
  console.error(err instanceof Error ? err.message : String(err));
  process.exitCode = 1;
});
