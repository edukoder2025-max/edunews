import { requireAdmin } from '../../../../../../lib/admin-auth';
import {
  rejectExecutionAndRestartRedactor,
  returnExecutionToQueueWithNote,
} from '../../../../../../lib/pipeline/orchestrator';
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

  let body: { nota?: unknown; autor?: unknown; mode?: unknown };
  try {
    body = (await request.json()) as { nota?: unknown; autor?: unknown; mode?: unknown };
  } catch {
    return json(400, { error: 'invalid_json' });
  }

  const nota = typeof body.nota === 'string' ? body.nota.trim() : '';
  const autor = typeof body.autor === 'string' && body.autor.trim() ? body.autor.trim() : actor;
  const mode = body.mode === 'api_redactor' ? 'api_redactor' : 'antigravity_queue';
  if (nota.length < 5 || nota.length > 2000) {
    return json(422, {
      error: 'rejection_note_required',
      detail: 'Indicá una observación concreta (5 a 2000 caracteres) para ajustar el informe.',
    });
  }

  try {
    const repo = createSupabasePipelineRepository();
    const outcome =
      mode === 'api_redactor'
        ? await rejectExecutionAndRestartRedactor({ ejecucionId: id, autor, nota }, { repo, env: process.env })
        : await returnExecutionToQueueWithNote({ ejecucionId: id, autor, nota }, { repo, env: process.env });
    return json(200, { ok: outcome.ok, outcome });
  } catch (err) {
    const msg = err instanceof Error ? err.message : 'pipeline_reject_failed';
    return json(503, { error: 'pipeline_reject_failed', detail: msg });
  }
}
