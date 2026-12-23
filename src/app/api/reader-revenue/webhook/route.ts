import { handleReaderRevenueWebhook } from '../../../../lib/reader-revenue-webhook';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

export async function POST(request: Request): Promise<Response> {
  return handleReaderRevenueWebhook(request);
}
