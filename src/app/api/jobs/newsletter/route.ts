import { createSupabaseNewsletterStore, handleNewsletterDigestJob } from '../../../../lib/newsletter-digest-job';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

async function run(request: Request): Promise<Response> {
  return handleNewsletterDigestJob(request, {
    cronSecret: process.env.CRON_SECRET,
    enabled: process.env.NEWSLETTER_AUTO_ENABLED === 'true',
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
