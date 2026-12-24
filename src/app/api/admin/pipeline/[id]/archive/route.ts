import { requireAdmin } from '../../../../../../lib/admin-auth';
import {
  appendObservationToExecution,
  approveCandidateExecution,
  discardPipelineExecution,
  provideMissingSourceUrl,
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

  let body: {
    action?: unknown;
    motivo?: unknown;
    observacion?: unknown;
    aprobadorNombre?: unknown;
    nota?: unknown;
    fuenteUrl?: unknown;
    organismo?: unknown;
    fechaDocumento?: unknown;
    autor?: unknown;
  } = {};
  try {
    body = (await request.json()) as typeof body;
  } catch {
    body = {};
  }

  const action =
    body.action === 'requeue'
      ? 'requeue'
      : body.action === 'annotate'
        ? 'annotate'
        : body.action === 'approve_candidate'
          ? 'approve_candidate'
          : body.action === 'provide_source'
            ? 'provide_source'
            : 'discard';
  const motivo = typeof body.motivo === 'string' ? body.motivo : undefined;
  const observacion = typeof body.observacion === 'string' ? body.observacion : '';

  try {
    const repo = createSupabasePipelineRepository();
    const res =
      action === 'requeue'
        ? await requeueExecutionToAntigravity(id, { repo, env: process.env })
        : action === 'annotate'
          ? await appendObservationToExecution({ ejecucionId: id, observacion }, { repo, env: process.env })
          : action === 'approve_candidate'
            ? await approveCandidateExecution(
                {
                  ejecucionId: id,
                  aprobadorNombre: typeof body.aprobadorNombre === 'string' ? body.aprobadorNombre : '',
                  nota: typeof body.nota === 'string' ? body.nota : null,
                },
                { repo, env: process.env },
              )
            : action === 'provide_source'
              ? await provideMissingSourceUrl(
                  {
                    ejecucionId: id,
                    fuenteUrl: typeof body.fuenteUrl === 'string' ? body.fuenteUrl : '',
                    organismo: typeof body.organismo === 'string' ? body.organismo : '',
                    fechaDocumento: typeof body.fechaDocumento === 'string' ? body.fechaDocumento : undefined,
                    autor: typeof body.autor === 'string' ? body.autor : '',
                  },
                  { repo, env: process.env },
                )
              : await discardPipelineExecution({ ejecucionId: id, motivo }, { repo, env: process.env });

    if (!res.ok || !res.execution) {
      return json(res.execution ? 409 : 400, { ok: false, error: res.error || 'archive_action_failed', execution: res.execution });
    }
    return json(200, { ok: true, execution: res.execution });
  } catch (err) {
    const msg = err instanceof Error ? err.message : 'pipeline_archive_failed';
    return json(503, { error: 'pipeline_archive_unavailable', detail: msg });
  }
}
