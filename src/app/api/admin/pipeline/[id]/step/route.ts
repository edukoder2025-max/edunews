import { requireAdmin } from '../../../../../../lib/admin-auth';
import { advancePipelineOneStage } from '../../../../../../lib/pipeline/orchestrator';
import { createSupabasePipelineRepository } from '../../../../../../lib/pipeline/supabase-repo';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';
export const maxDuration = 60;

function json(status: number, body: unknown): Response {
  return Response.json(body, {
    status,
    headers: { 'Cache-Control': 'no-store, max-age=0', 'X-Content-Type-Options': 'nosniff' },
  });
}

export async function POST(
  request: Request,
  context: { params: Promise<{ id: string }> },
): Promise<Response> {
  const actor = await requireAdmin(request);
  if (!actor) return json(401, { error: 'admin_authentication_required' });

  const { id } = await context.params;
  if (!id || id.length > 80) return json(400, { error: 'invalid_execution_id' });

  try {
    const repo = createSupabasePipelineRepository();
    const outcome = await advancePipelineOneStage(id, {
      repo,
      env: process.env,
    });
    if (!outcome.execution) {
      return json(404, { ok: false, error: outcome.error || 'execution_not_found', outcome });
    }
    return json(200, { ok: outcome.ok, outcome });
  } catch (err) {
    const msg = err instanceof Error ? err.message : 'pipeline_step_failed';
    return json(503, { error: 'pipeline_step_unavailable', detail: msg });
  }
}
