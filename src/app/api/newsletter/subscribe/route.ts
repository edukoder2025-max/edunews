import { handleNewsletterSubscribe } from '../../../../lib/newsletter-subscribe-handler';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

export async function POST(request: Request): Promise<Response> {
  return handleNewsletterSubscribe(request);
}
