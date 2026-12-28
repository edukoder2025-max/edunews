import { listPublishedInformes } from '@/lib/public-reports';
import { buildRssFeedXml } from '@/lib/rss-feed';

export const dynamic = 'force-dynamic';

export async function GET(): Promise<Response> {
  const reports = await listPublishedInformes(50);
  const xml = buildRssFeedXml(reports);
  return new Response(xml, {
    status: 200,
    headers: {
      'Content-Type': 'application/rss+xml; charset=utf-8',
      'Cache-Control': 'public, s-maxage=300, stale-while-revalidate=600',
    },
  });
}
