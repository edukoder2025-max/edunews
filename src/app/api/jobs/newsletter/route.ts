import { createSupabaseNewsletterStore, handleNewsletterDigestJob } from '../../../../lib/newsletter-digest-job';
import { isJobsEnabled } from '../../../../lib/pipeline/preflight';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

async function run(request: Request): Promise<Response> {
  if (!isJobsEnabled(process.env)) {
    return Response.json(
      { error: 'jobs_disabled', jobsEnabled: false },
      { status: 403, headers: { 'Cache-Control': 'no-store, max-age=0' } },
    );
  }
  return handleNewsletterDigestJob(request, {
    cronSecret: process.env.CRON_SECRET,
    enabled: isJobsEnabled(process.env) && process.env.NEWSLETTER_AUTO_ENABLED === 'true',
    env: process.env,
    store: createSupabaseNewsletterStore(),
  });
}

export async function GET(request: Request): Promise<Response> {
  return run(request);
}

export async function POST(request: Request): Promise<Response> {
  return run(request);
}
