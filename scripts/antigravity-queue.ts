import { existsSync, readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { createClient, type SupabaseClient } from '@supabase/supabase-js';
import { computeOutletDistribution } from '../src/lib/editorial-concentration';
import { extraerApertura } from '../src/lib/editorial-validator';
import {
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
  const { data: queuedRows, error: qErr } = await db
    .from('pipeline_ejecuciones')
    .select('id,medio,url_canonica,titular_pieza,encuadre,creado_en')
    .in('estado', ['tema_cargado', 'pendiente_humano', 'necesita_humano'])
    .order('creado_en', { ascending: false })
    .limit(50);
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
        activeQueueOrReview: (queuedRows ?? []).map((r) => ({
          id: r.id,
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
  const { data, error } = await db
    .from('pipeline_ejecuciones')
    .select(EXECUTION_SELECT_COLS)
    .in('estado', ['tema_cargado', 'necesita_humano'])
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
        titular_pieza: item.execution.titular_pieza,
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

async function cmdEnqueue(db: SupabaseClient, jsonPath: string): Promise<void> {
  const raw = readFileSync(resolve(process.cwd(), jsonPath), 'utf8');
  const parsed = JSON.parse(raw) as unknown;
  const rawItems: unknown[] = Array.isArray(parsed)
    ? parsed
    : parsed && typeof parsed === 'object' && Array.isArray((parsed as { items?: unknown }).items)
      ? ((parsed as { items: unknown[] }).items)
      : [parsed];

  if (rawItems.length === 0 || rawItems.length > 10) {
    throw new Error(`El archivo debe contener entre 1 y 10 encargos (recibidos: ${rawItems.length}).`);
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
    const out = await enqueuePipelineTopic(item, { repo, env: process.env });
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

  console.log(
    JSON.stringify(
      {
        procesados: results.length,
        encolados_nuevos: results.filter((r) => r.ok && !r.cachedHit).length,
        duplicados_omitidos: results.filter((r) => r.ok && r.cachedHit).length,
        rechazados: results.filter((r) => !r.ok).length,
        resultados: results,
      },
      null,
      2,
    ),
  );
  if (results.every((r) => !r.ok)) {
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

async function main(): Promise<void> {
  const [, , subcmd, arg] = process.argv;
  if (!subcmd || ['help', '--help', '-h'].includes(subcmd)) {
    console.log(
      [
        'Uso: npx tsx scripts/antigravity-queue.ts <comando> [arg]',
        'Comandos:',
        '  outlets              Lista medios curados, cupo 40% en 30d y encargos activos (para Radar Diario)',
        '  enqueue <file.json>  Ejecuta preflight Etapa 0 y guarda 1..5 encargos en tema_cargado',
        '  list                 Lista encargos pendientes en tema_cargado / necesita_humano',
        '  show <ejecucionId>   Muestra el detalle completo, enfoque y notas humanas del encargo',
        '  validate <file.json> Valida en seco fuentes HTTP 200, citas, cifras, validador y Auditora',
        '  submit <file.json>   Valida y guarda en Supabase pasando el encargo a pendiente_humano',
      ].join('\n'),
    );
    return;
  }

  const db = getSupabaseClient();
  if (subcmd === 'outlets') {
    await cmdOutlets(db);
    return;
  }
  if (subcmd === 'enqueue') {
    if (!arg) throw new Error('Falta <file.json>');
    await cmdEnqueue(db, arg);
    return;
  }
  if (subcmd === 'list') {
    await cmdList(db);
    return;
  }
  if (subcmd === 'show') {
    if (!arg) throw new Error('Falta <ejecucionId>');
    await cmdShow(db, arg);
    return;
  }
  if (subcmd === 'validate') {
    if (!arg) throw new Error('Falta <file.json>');
    await cmdApply(db, arg, true);
    return;
  }
  if (subcmd === 'submit') {
    if (!arg) throw new Error('Falta <file.json>');
    await cmdApply(db, arg, false);
    return;
  }
  throw new Error(`Comando desconocido: ${subcmd}`);
}

main().catch((err) => {
  console.error(err instanceof Error ? err.message : String(err));
  process.exitCode = 1;
});
