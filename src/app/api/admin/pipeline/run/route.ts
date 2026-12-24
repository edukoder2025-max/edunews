import { requireAdmin } from '../../../../../lib/admin-auth';
import { runPipelineFromStart, startPipelineStage0And1 } from '../../../../../lib/pipeline/orchestrator';
import { createSupabasePipelineRepository } from '../../../../../lib/pipeline/supabase-repo';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';
export const maxDuration = 60;

function json(status: number, body: unknown): Response {
  return Response.json(body, {
    status,
    headers: { 'Cache-Control': 'no-store, max-age=0', 'X-Content-Type-Options': 'nosniff' },
  });
}

export async function POST(request: Request): Promise<Response> {
  const actor = await requireAdmin(request);
  if (!actor) return json(401, { error: 'admin_authentication_required' });

  let body: unknown;
  try {
    body = await request.json();
  } catch {
    return json(400, { error: 'invalid_json' });
  }

  try {
    const repo = createSupabasePipelineRepository();
    const stepByStep = Boolean(
      body && typeof body === 'object' && !Array.isArray(body) && (body as { stepByStep?: unknown }).stepByStep === true,
    );
    const runner = stepByStep ? startPipelineStage0And1 : runPipelineFromStart;
    const outcome = await runner(body, {
      repo,
      env: process.env,
    });

    if (!outcome.execution) {
      const status = (outcome.preflight?.errors?.length ?? 0) > 0 ? 409 : 422;
      return json(status, {
        ok: false,
        error: outcome.error || 'preflight_blocked',
        outcome,
      });
    }

    return json(200, {
      ok: outcome.ok,
      outcome,
    });
  } catch (err) {
    const msg = err instanceof Error ? err.message : 'pipeline_run_failed';
    return json(503, { error: 'pipeline_run_unavailable', detail: msg });
  }
}
