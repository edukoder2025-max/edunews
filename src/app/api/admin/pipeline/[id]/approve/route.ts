import { revalidatePath } from 'next/cache';
import { requireAdmin } from '../../../../../../lib/admin-auth';
import { approveExecutionAndPublish } from '../../../../../../lib/pipeline/orchestrator';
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

  let body: { aprobadorNombre?: unknown; nota?: unknown };
  try {
    body = (await request.json()) as { aprobadorNombre?: unknown; nota?: unknown };
  } catch {
    return json(400, { error: 'invalid_json' });
  }

  const aprobadorNombre = typeof body.aprobadorNombre === 'string' ? body.aprobadorNombre.trim() : '';
  const nota = typeof body.nota === 'string' ? body.nota.trim().slice(0, 2000) : null;
  if (!aprobadorNombre) {
    return json(422, {
      error: 'human_reviewer_required',
      detail: 'aprobado_por exige nombre y apellido humano válido ("Redacción El Irónico" no cuenta).',
    });
  }

  try {
    const repo = createSupabasePipelineRepository();
    const result = await approveExecutionAndPublish(
      { ejecucionId: id, aprobadorNombre, nota, enforceArtPublishHours: true },
      {
        repo,
        env: process.env,
        revalidatePublicPaths: async (slug: string) => {
          revalidatePath('/');
          revalidatePath('/informes');
          revalidatePath(`/informes/${slug}`);
          revalidatePath('/sitemap.xml');
        },
      },
    );

    if (!result.ok) {
      const status = result.execution ? 409 : 422;
      return json(status, {
        ok: false,
        error: result.error || 'publish_rejected',
        execution: result.execution,
      });
    }

    return json(201, {
      ok: true,
      execution: result.execution,
      publishedUrl: result.publishedUrl,
    });
  } catch (err) {
    const msg = err instanceof Error ? err.message : 'pipeline_publish_failed';
    return json(503, { error: 'pipeline_publish_failed', detail: msg });
  }
}
