import { requireAdmin } from '../../../../../lib/admin-auth';
import { recordPreanalysisGeminiAttempt } from '../../../../../lib/editorial-draft-persistence';
import { handleEditorialPreanalysisRequest } from '../../../../../lib/editorial-preanalysis';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';
export const maxDuration = 30;

export async function POST(request: Request): Promise<Response> {
  const adminEmail = await requireAdmin(request);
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
