import 'server-only';
import { isJobsEnabled } from '../../../../../src/lib/pipeline/preflight';
import { createAdminSupabaseClient } from '../../../../../src/lib/supabase-server';
import { createClickbaitAnalyzer, type UsageLedger } from '../../../../../src/lib/gemini';
import { handleClickbaitJob, type ClickbaitJobRepository, type ClickbaitScoreRow } from '../../../../../src/lib/clickbait-job';

function createRepository(): ClickbaitJobRepository {
  const supabase = createAdminSupabaseClient();
  const ledger: UsageLedger = {
    async countToday(service) {
      const start = new Date();
      start.setUTCHours(0, 0, 0, 0);
      const { count, error } = await supabase.from('api_usage').select('id', { count: 'exact', head: true })
        .eq('servicio', service).gte('registrado_en', start.toISOString());
      if (error) throw new Error('Could not read Gemini daily usage');
      return count ?? 0;
    },
    async record(service, route, calls) {
      const { error } = await supabase.from('api_usage').insert({
        servicio: service,
        ruta: route,
        llamadas: calls,
        costo_estimado: 0,
        metadata: { role: 'GENERADORA+EDITORA', operation: 'headline_scoring' },
      });
      if (error) throw new Error('Could not record Gemini usage');
    },
  };
  return {
    ...ledger,
    async fetchUnscored(limit) {
      const { data: headlines, error } = await supabase.from('titulares')
        .select('id,titulo,url_source,titulo_sha256,medio_id')
        .order('primera_lectura_en', { ascending: true }).limit(limit);
      if (error) throw new Error('Could not read headlines');
      const { data: scored, error: scoredError } = await supabase.from('puntajes').select('titular_id');
      if (scoredError) throw new Error('Could not check existing score records');
      const scoredIds = new Set((scored ?? []).map((row) => String(row.titular_id)));
      return (headlines ?? []).filter((row) => !scoredIds.has(String(row.id))).map((row) => ({
        id: row.id,
        title: row.titulo,
        sourceUrl: row.url_source,
        titleHash: row.titulo_sha256,
        mediumId: row.medio_id,
      }));
    },
    async fetchScoredHashes() {
      const { data, error } = await supabase.from('puntajes')
        .select('titulares!inner(titulo_sha256)').limit(10_000);
      if (error) throw new Error('Could not read scored title hashes');
      return new Set((data ?? []).flatMap((row) => {
        const relation = row.titulares as unknown as { titulo_sha256?: string } | null;
        return relation?.titulo_sha256 ? [relation.titulo_sha256] : [];
      }));
    },
    async storeScores(rows: ClickbaitScoreRow[]) {
      const { error } = await supabase.from('puntajes').upsert(rows, {
        onConflict: 'titular_id,criterio',
        ignoreDuplicates: true,
      });
      if (error) throw new Error('Could not store clickbait scores');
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
  return handleClickbaitJob(request, {
    cronSecret: process.env.CRON_SECRET,
    enabled: isJobsEnabled(process.env) && process.env.CLICKBAIT_JOB_ENABLED === 'true',
    createRepository,
    createAnalyzer: (ledger) => createClickbaitAnalyzer({ ledger }),
  });
}
