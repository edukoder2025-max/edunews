import { existsSync, readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { createClient, type SupabaseClient } from '@supabase/supabase-js';
import { extraerApertura } from '../src/lib/editorial-validator';
import {
  createPipelineSharedRepo,
  EXECUTION_SELECT_COLS,
} from '../src/lib/pipeline/supabase-repo-core';
import { validateAndApplyWorkerResult } from '../src/lib/pipeline/worker-submit';
import type { PipelineRepository } from '../src/lib/pipeline/orchestrator';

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

function createWorkerRepo(db: SupabaseClient): Pick<
  PipelineRepository,
  | 'listRecentAperturas'
  | 'getExecutionFull'
  | 'saveAfirmaciones'
  | 'saveVerificationArtifacts'
  | 'saveBorradorVersion'
  | 'saveAuditoria'
  | 'updateExecution'
> {
  const shared = createPipelineSharedRepo(db);
  return {
    getExecutionFull: shared.getExecutionFull,
    saveAfirmaciones: shared.saveAfirmaciones,
    saveVerificationArtifacts: shared.saveVerificationArtifacts,
    saveBorradorVersion: shared.saveBorradorVersion,
    saveAuditoria: shared.saveAuditoria,
    updateExecution: shared.updateExecution,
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
  };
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
    .map((item) => ({
      ejecucionId: item.execution.id,
      estado: item.execution.estado,
      medio: item.execution.medio,
      url_canonica: item.execution.url_canonica,
      publicado_segun_medio: item.execution.publicado_segun_medio,
      titular_pieza: item.execution.titular_pieza,
      enfoque_profesional:
        Array.isArray((item.execution.encuadre as Record<string, unknown>)?.enfoque_profesional)
          ? (item.execution.encuadre as Record<string, unknown>).enfoque_profesional
          : [],
      observaciones_editor: item.execution.observaciones_editor,
      citas_editor: item.execution.citas_editor,
      fuentes_editor: item.execution.fuentes_editor,
      notas_humanas: item.notas_humanas,
    }));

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

async function cmdApply(db: SupabaseClient, jsonPath: string, dryRun: boolean): Promise<void> {
  const raw = readFileSync(resolve(process.cwd(), jsonPath), 'utf8');
  const parsed = JSON.parse(raw) as unknown;
  const repo = createWorkerRepo(db);
  const res = await validateAndApplyWorkerResult(parsed, {
    repo: repo as PipelineRepository,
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
        '  list                 Lista encargos pendientes en tema_cargado / necesita_humano',
        '  show <ejecucionId>   Muestra el detalle completo y notas humanas del encargo',
        '  validate <file.json> Valida en seco fuentes HTTP 200, citas, cifras, validador y Auditora',
        '  submit <file.json>   Valida y guarda en Supabase pasando el encargo a pendiente_humano',
      ].join('\n'),
    );
    return;
  }

  const db = getSupabaseClient();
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
