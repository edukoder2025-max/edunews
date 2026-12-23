import { handleWeeklyReportDraft } from '../../../../lib/weekly-report-draft';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

export async function POST(request: Request): Promise<Response> {
  return handleWeeklyReportDraft(request, process.env.REPORT_CRON_SECRET);
}
