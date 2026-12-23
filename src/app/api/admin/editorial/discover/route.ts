import { requireAdmin } from '../../../../../lib/admin-auth';
import { buildGdeltSearchQuery, discoverEditorialRadarTopics } from '../../../../../lib/editorial-radar';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

function json(status: number, body: unknown): Response {
  return Response.json(body, {
    status,
    headers: { 'Cache-Control': 'no-store, max-age=0', 'X-Content-Type-Options': 'nosniff' },
  });
}

export async function GET(request: Request): Promise<Response> {
  const adminEmail = await requireAdmin(request);
  if (!adminEmail) return json(401, { error: 'admin_authentication_required' });
  const allowedEnv = process.env.VERCEL_ENV === 'preview' || process.env.VERCEL_ENV === 'production';
  if (!allowedEnv || process.env.EDITORIAL_GENERATION_ENABLED !== 'true') {
    return json(404, { error: 'preview_discovery_disabled' });
  }
  const url = new URL(request.url);
  const customQuery = url.searchParams.get('q')?.trim();
  if (customQuery && customQuery.length > 200) return json(400, { error: 'query_too_long' });

  const result = await discoverEditorialRadarTopics({
    gdeltQueries: [buildGdeltSearchQuery(customQuery)],
    searchQuery: customQuery || undefined,
    maxPerGdeltQuery: 15,
    maxPerRssFeed: 3,
    maxTotal: 20,
  });

  return json(200, {
    ok: true,
    gdeltAttributionRequired: true,
    ...result,
  });
}
