import { requireAdmin } from '../../../../../lib/admin-auth';
import { runBoundedProposalsGeneration } from '../../../../../lib/daily-proposals-job';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

function json(status: number, body: unknown): Response {
  return Response.json(body, {
    status,
    headers: { 'Cache-Control': 'no-store, max-age=0', 'X-Content-Type-Options': 'nosniff' },
  });
}

export async function POST(request: Request): Promise<Response> {
  const actor = await requireAdmin(request);
  if (!actor) return json(401, { error: 'admin_authentication_required' });
  if (process.env.JOBS_ENABLED !== 'true' || process.env.NEWS_PROVIDERS_ENABLED !== 'true') {
    return json(410, {
      error: 'news_providers_disabled',
      message: 'Proveedores externos GDELT y RSS desactivados (JOBS_ENABLED=false). Cargá cada tema manualmente en /admin.',
    });
  }
  return runBoundedProposalsGeneration();
}
