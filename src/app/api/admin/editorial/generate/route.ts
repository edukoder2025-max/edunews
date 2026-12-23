import { requireAdmin } from '../../../../../lib/admin-auth';
import { handleEditorialDraftGeneration } from '../../../../../lib/editorial-draft-service';
import {
  listRecentPublishedAperturas,
  persistGeneratedEditorialDraft,
  recordEditorialGeminiAttempt,
} from '../../../../../lib/editorial-draft-persistence';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';
export const maxDuration = 60;

export async function POST(request: Request): Promise<Response> {
  const adminEmail = await requireAdmin(request);
  return handleEditorialDraftGeneration(
    request,
    adminEmail,
    {
      VERCEL_ENV: process.env.VERCEL_ENV,
      EDITORIAL_GENERATION_ENABLED: process.env.EDITORIAL_GENERATION_ENABLED,
    },
    {
      persist: persistGeneratedEditorialDraft,
      recordAttempt: recordEditorialGeminiAttempt,
      getRecentAperturas: () => listRecentPublishedAperturas(30),
    },
  );
}
