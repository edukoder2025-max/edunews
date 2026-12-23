import { requireAdmin } from '../../../../../lib/admin-auth';
import { runBoundedProposalsGeneration } from '../../../../../lib/daily-proposals-job';
import { createProposalsRepository } from '../../../../../lib/proposals-persistence';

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
  const allowedEnv = process.env.VERCEL_ENV === 'preview' || process.env.VERCEL_ENV === 'production';
  if (!allowedEnv || process.env.EDITORIAL_GENERATION_ENABLED !== 'true') {
    return json(404, { error: 'preview_generation_disabled' });
  }
  return runBoundedProposalsGeneration({
    maxPerRun: 2,
    createRepository: () => createProposalsRepository('/api/admin/editorial/propose', 'admin_radar_proposals'),
  });
}
