import { requireAdmin } from '../../../../../lib/admin-auth';
import { buildGdeltSearchQuery, discoverEditorialRadarTopics } from '../../../../../lib/editorial-radar';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';
export const maxDuration = 30;

function json(status: number, body: unknown): Response {
  return Response.json(body, {
    status,
    headers: { 'Cache-Control': 'no-store, max-age=0', 'X-Content-Type-Options': 'nosniff' },
  });
}

export async function GET(request: Request): Promise<Response> {
  const adminEmail = await requireAdmin(request);
  if (!adminEmail) return json(401, { error: 'admin_authentication_required' });
  if (process.env.JOBS_ENABLED !== 'true' || process.env.NEWS_PROVIDERS_ENABLED !== 'true') {
    return json(410, {
      error: 'news_providers_disabled',
      message: 'Proveedores externos GDELT y RSS desactivados (JOBS_ENABLED=false). Usá el pipeline de 4 etapas en /admin.',
    });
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
