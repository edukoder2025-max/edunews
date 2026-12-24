import { requireAdmin } from '../../../../../../lib/admin-auth';
import {
  appendObservationToExecution,
  discardPipelineExecution,
  requeueExecutionToAntigravity,
} from '../../../../../../lib/pipeline/orchestrator';
import { createSupabasePipelineRepository } from '../../../../../../lib/pipeline/supabase-repo';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';
export const maxDuration = 30;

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

  let body: { action?: unknown; motivo?: unknown; observacion?: unknown } = {};
  try {
    body = (await request.json()) as { action?: unknown; motivo?: unknown; observacion?: unknown };
  } catch {
    body = {};
  }

  const action =
    body.action === 'requeue' ? 'requeue' : body.action === 'annotate' ? 'annotate' : 'discard';
  const motivo = typeof body.motivo === 'string' ? body.motivo : undefined;
  const observacion = typeof body.observacion === 'string' ? body.observacion : '';

  try {
    const repo = createSupabasePipelineRepository();
    const res =
      action === 'requeue'
        ? await requeueExecutionToAntigravity(id, { repo, env: process.env })
        : action === 'annotate'
          ? await appendObservationToExecution({ ejecucionId: id, observacion }, { repo, env: process.env })
          : await discardPipelineExecution({ ejecucionId: id, motivo }, { repo, env: process.env });

    if (!res.ok || !res.execution) {
      return json(res.execution ? 409 : 404, { ok: false, error: res.error || 'archive_action_failed', execution: res.execution });
    }
    return json(200, { ok: true, execution: res.execution });
  } catch (err) {
    const msg = err instanceof Error ? err.message : 'pipeline_archive_failed';
    return json(503, { error: 'pipeline_archive_unavailable', detail: msg });
  }
}
