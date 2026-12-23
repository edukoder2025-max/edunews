import { handleDailyProposalsJob } from '../../../../../src/lib/daily-proposals-job';
import { createProposalsRepository } from '../../../../../src/lib/proposals-persistence';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

async function run(request: Request): Promise<Response> {
  return handleDailyProposalsJob(request, {
    cronSecret: process.env.CRON_SECRET,
    enabled: process.env.AUTO_PROPOSALS_ENABLED === 'true',
    createRepository: () => createProposalsRepository('/api/jobs/propuestas', 'daily_auto_proposals'),
  });
}

export async function GET(request: Request): Promise<Response> { return run(request); }
export async function POST(request: Request): Promise<Response> { return run(request); }
