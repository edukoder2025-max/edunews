import feeds from '../../../../../feeds.json';
import { isJobsEnabled } from '../../../../../src/lib/pipeline/preflight';
import { handleIngestion, type IngestionRepository, type SiteFeed } from '../../../../../src/lib/ingestion';
import { createAdminSupabaseClient } from '../../../../../src/lib/supabase-server';
import type { ParsedHeadline } from '../../../../../src/lib/rss';

const MAX_RSS_BYTES = 1_000_000;

async function fetchRss(feedUrl: string): Promise<string> {
  const url = new URL(feedUrl);
  if (url.protocol !== 'https:') throw new Error('RSS endpoint must use HTTPS');

  const response = await fetch(url, {
    cache: 'no-store',
    redirect: 'error',
    signal: AbortSignal.timeout(12_000),
    headers: {
      Accept: 'application/rss+xml, application/atom+xml, application/xml, text/xml;q=0.9',
      'User-Agent': 'ElIronicoInternalHeadlineIndexer/1.0',
    },
  });
  if (!response.ok) throw new Error('Feed request failed');
  const declaredLength = Number(response.headers.get('content-length') || 0);
  if (declaredLength > MAX_RSS_BYTES) throw new Error('RSS response exceeds the 1 MB limit');
  if (!response.body) throw new Error('RSS response has no body');
  const reader = response.body.getReader();
  const chunks: Uint8Array[] = [];
  let totalBytes = 0;
  try {
    while (true) {
      const { done, value } = await reader.read();
      if (done) break;
      totalBytes += value.byteLength;
      if (totalBytes > MAX_RSS_BYTES) {
        await reader.cancel();
        throw new Error('RSS response exceeds the 1 MB limit');
      }
      chunks.push(value);
    }
  } finally {
    reader.releaseLock();
  }
  return new TextDecoder('utf-8', { fatal: true }).decode(Buffer.concat(chunks));
}

function createRepository(): IngestionRepository {
  const supabase = createAdminSupabaseClient();
  return {
    async isIngestionEnabled(): Promise<boolean> {
      const { data, error } = await supabase
        .from('config')
        .select('valor')
        .eq('clave', 'ingesta_habilitada')
        .maybeSingle();
      if (error) throw new Error('Could not read ingestion gate');
      return data?.valor === true;
    },
    async upsertMedium(feed: SiteFeed): Promise<string> {
      const { data, error } = await supabase
        .from('medios')
        .upsert({ slug: feed.slug, nombre: feed.name, pais: feed.country, url: feed.url, feed_url: feed.feed_url, activo: feed.active, verificacion_nota: feed.verification_note ?? null }, { onConflict: 'slug' })
        .select('id').single();
      if (error || !data?.id) throw new Error('Could not resolve feed source');
      return data.id as string;
    },
    async upsertHeadline(mediumId: string, headline: ParsedHeadline) {
      const { data, error } = await supabase.rpc('registrar_titular_rss', {
        p_medio_id: mediumId, p_url_source: headline.sourceUrl, p_titulo: headline.title,
        p_titulo_normalizado: headline.normalizedTitle, p_titulo_sha256: headline.sha256,
        p_publicado_en: headline.publishedAt,
      });
      if (error || !['inserted', 'unchanged', 'changed'].includes(String(data))) throw new Error('Could not record feed headline');
      return data as 'inserted' | 'unchanged' | 'changed';
    },
  };
}

export async function GET(request: Request): Promise<Response> {
  if (!isJobsEnabled(process.env) || process.env.INGESTION_ENABLED !== 'true') {
    return Response.json(
      { error: 'ingestion_disabled', jobsEnabled: false },
      { status: 404, headers: { 'Cache-Control': 'no-store, max-age=0' } },
    );
  }
  return handleIngestion(request, {
    cronSecret: process.env.CRON_SECRET,
    feeds: feeds as SiteFeed[],
    fetchFeed: fetchRss,
    createRepository,
  });
}
