import { requireAdmin } from '../../../../lib/admin-auth';
import { computeOutletDistribution } from '../../../../lib/editorial-concentration';
import { DEFAULT_EDITORIAL_OWNER_NAME } from '../../../../lib/seo-config';
import { createAdminSupabaseClient } from '../../../../lib/supabase-server';
import { getRoleConfigSummary, QUOTA_WARNING_THRESHOLD } from '../../../../lib/pipeline/gemini-roles';
import {
  CURATED_OUTLETS,
  isJobsEnabled,
  isLecturaAutomaticaEnabled,
  LECTURA_AUTOMATICA_LEGAL_NOTICE,
} from '../../../../lib/pipeline/preflight';
import { createSupabasePipelineRepository } from '../../../../lib/pipeline/supabase-repo';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

function json(status: number, body: unknown): Response {
  return Response.json(body, {
    status,
    headers: { 'Cache-Control': 'no-store, max-age=0', 'X-Content-Type-Options': 'nosniff' },
  });
}

function isMissingPipelineSchemaError(error: unknown): boolean {
  const msg = error instanceof Error ? error.message : String(error ?? '');
  return /42P01|PGRST205|pipeline_ejecuciones|pipeline_llamadas|criticas_informe|schema cache/i.test(msg);
}

export async function GET(request: Request): Promise<Response> {
  const actor = await requireAdmin(request);
  if (!actor) return json(401, { error: 'admin_authentication_required' });

  const env = process.env;
  const repo = createSupabasePipelineRepository();
  const roleSummaries = getRoleConfigSummary(env);

  try {
    const adminDb = createAdminSupabaseClient();
    const [executions, recentOutlets, opsRes] = await Promise.all([
      repo.listExecutions(),
      repo.listRecentPublishedOutlets(30),
      adminDb
        .from('editorial_operaciones')
        .select('id,tipo,estado,titulo,resumen,payload,creado_en,revisado_por,revisado_en')
        .order('creado_en', { ascending: false })
        .limit(30),
    ]);
    const operations = opsRes.error ? [] : (opsRes.data ?? []);
    const concentration = computeOutletDistribution(recentOutlets);

    const quotas = await Promise.all(
      roleSummaries.map(async (role) => {
        const usedToday = await repo.countTodayByRole(role.rol).catch(() => 0);
        const ratio = role.dailyLimit > 0 ? usedToday / role.dailyLimit : 0;
        const warning =
          ratio >= QUOTA_WARNING_THRESHOLD
            ? `Aviso de cuota (${role.rol}): ${usedToday}/${role.dailyLimit} llamadas hoy (${Math.round(ratio * 100)}%).`
            : null;
        return {
          ...role,
          usedToday,
          ratio,
          exhausted: usedToday >= role.dailyLimit,
          warning,
        };
      }),
    );

    return json(200, {
      ok: true,
      schemaReady: true,
      actorEmail: actor,
      defaultOwnerName: DEFAULT_EDITORIAL_OWNER_NAME,
      executions,
      operations,
      concentration,
      quotas,
      curatedOutlets: CURATED_OUTLETS,
      lecturaAutomatica: isLecturaAutomaticaEnabled(env),
      lecturaAutomaticaNotice: LECTURA_AUTOMATICA_LEGAL_NOTICE,
      jobsEnabled: isJobsEnabled(env),
    });
  } catch (err) {
    if (isMissingPipelineSchemaError(err)) {
      const recentOutlets = await repo.listRecentPublishedOutlets(30).catch(() => []);
      return json(200, {
        ok: true,
        schemaReady: false,
        migrationPending: '0005_strict_publish_guards_and_criticas.sql + 0006_pipeline_4_etapas.sql',
        actorEmail: actor,
        defaultOwnerName: DEFAULT_EDITORIAL_OWNER_NAME,
        executions: [],
        operations: [],
        concentration: computeOutletDistribution(recentOutlets),
        quotas: roleSummaries.map((role) => ({
          ...role,
          usedToday: 0,
          ratio: 0,
          exhausted: false,
          warning: null,
        })),
        curatedOutlets: CURATED_OUTLETS,
        lecturaAutomatica: isLecturaAutomaticaEnabled(env),
        lecturaAutomaticaNotice: LECTURA_AUTOMATICA_LEGAL_NOTICE,
        jobsEnabled: isJobsEnabled(env),
      });
    }
    return json(503, { error: 'pipeline_state_unavailable' });
  }
}
