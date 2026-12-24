import { requireAdmin } from '../../../../../lib/admin-auth';
import { recordPreanalysisGeminiAttempt } from '../../../../../lib/editorial-draft-persistence';
import { handleEditorialPreanalysisRequest } from '../../../../../lib/editorial-preanalysis';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';
export const maxDuration = 60;

export async function POST(request: Request): Promise<Response> {
  const adminEmail = await requireAdmin(request);
  if (!adminEmail) {
    return Response.json({ error: 'admin_authentication_required' }, { status: 401 });
  }
  if (process.env.LEGACY_GENERATOR_ENABLED !== 'true') {
    return Response.json(
      {
        error: 'legacy_generator_replaced',
        message: 'El preanálisis anterior fue reemplazado por la Etapa 1 (Analista) del pipeline de 4 etapas.',
      },
      { status: 410, headers: { 'Cache-Control': 'no-store, max-age=0', 'X-Content-Type-Options': 'nosniff' } },
    );
  }
  return handleEditorialPreanalysisRequest(
    request,
    adminEmail,
    {
      VERCEL_ENV: process.env.VERCEL_ENV,
      EDITORIAL_GENERATION_ENABLED: process.env.EDITORIAL_GENERATION_ENABLED,
    },
    {
      recordAttempt: recordPreanalysisGeminiAttempt,
    },
  );
}
