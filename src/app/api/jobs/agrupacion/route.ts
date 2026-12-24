import { createAdminSupabaseClient } from '../../../../lib/supabase-server';
import { isJobsEnabled } from '../../../../lib/pipeline/preflight';
import { GROUPING_JOB_ROUTE, handleGroupingJob, type GroupingJobRepository } from '../../../../lib/grouping-job';
import type { ComparisonGroup, ComparisonHeadline } from '../../../../lib/comparisons';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

function createRepository(): GroupingJobRepository {
  const client = createAdminSupabaseClient();
  return {
    async fetchPublishedHeadlines(limit): Promise<ComparisonHeadline[]> {
      const { data, error } = await client
        .from('titulares')
        .select('id, medio_id, titulo, url_source, publicado_en, medios!inner(nombre)')
        .eq('estado', 'published')
        .order('publicado_en', { ascending: false })
        .limit(limit);
      if (error) throw error;
      return (data ?? []).flatMap((raw) => {
        const row = raw as unknown as {
          id: string; medio_id: string; titulo: string; url_source: string; publicado_en: string | null;
          medios: { nombre: string } | { nombre: string }[] | null;
        };
        const medium = Array.isArray(row.medios) ? row.medios[0] : row.medios;
        if (!medium?.nombre) return [];
        return [{
          id: row.id,
          mediumId: row.medio_id,
          mediumName: medium.nombre,
          title: row.titulo,
          sourceUrl: row.url_source,
          publishedAt: row.publicado_en,
        }];
      });
    },
    async fetchGroupedHeadlineIds() {
      const { data, error } = await client.from('grupo_titulares').select('titular_id').limit(5000);
      if (error) throw error;
      return new Set((data ?? []).map((row) => String((row as { titular_id: string }).titular_id)));
    },
    async createOrGetGroup(group: ComparisonGroup): Promise<string> {
      const values = {
        slug: group.slug,
        titulo: group.title,
        analisis: group.analysis,
        estado: 'draft',
      };
      const { data, error } = await client.from('grupos').upsert(values, { onConflict: 'slug', ignoreDuplicates: true }).select('id').maybeSingle();
      if (error) throw error;
      if (data?.id) return String(data.id);
      const existing = await client.from('grupos').select('id').eq('slug', group.slug).maybeSingle();
      if (existing.error || !existing.data?.id) throw existing.error ?? new Error('group_not_found_after_upsert');
      return String(existing.data.id);
    },
    async attachHeadlines(groupId: string, headlineIds: string[]) {
      const rows = headlineIds.map((titular_id) => ({ grupo_id: groupId, titular_id }));
      const { error } = await client.from('grupo_titulares').upsert(rows, { onConflict: 'grupo_id,titular_id', ignoreDuplicates: true });
      if (error) throw error;
    },
  };
}

export async function POST(request: Request): Promise<Response> {
  if (!isJobsEnabled(process.env)) {
    return Response.json(
      { error: 'jobs_disabled', jobsEnabled: false },
      { status: 403, headers: { 'Cache-Control': 'no-store, max-age=0' } },
    );
  }
  return handleGroupingJob(request, {
    cronSecret: process.env.CRON_SECRET,
    enabled: isJobsEnabled(process.env) && process.env.GROUPING_JOB_ENABLED === 'true',
    createRepository,
  });
}

export const GET = async (): Promise<Response> => Response.json(
  { error: 'method_not_allowed', route: GROUPING_JOB_ROUTE },
  { status: 405, headers: { Allow: 'POST', 'Cache-Control': 'no-store, max-age=0' } },
);
