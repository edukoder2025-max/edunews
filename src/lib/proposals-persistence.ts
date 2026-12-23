import 'server-only';
import { createAdminSupabaseClient } from './supabase-server';
import type { DailyProposalsRepository } from './daily-proposals-job';
import type { EditorialAttemptRecord } from './editorial-generation';
import type { PendingEditorialRecord } from './editorial-draft-service';

/** Shared Supabase repository for bounded GDELT/RSS proposal generation (cron or admin-triggered). */
export function createProposalsRepository(
  usageRoute = '/api/jobs/propuestas',
  operation = 'daily_auto_proposals',
): DailyProposalsRepository {
  const supabase = createAdminSupabaseClient();
  return {
    async countTodayAutoProposals(): Promise<number> {
      const start = new Date();
      start.setUTCHours(0, 0, 0, 0);
      const { count, error } = await supabase
        .from('informes')
        .select('id', { count: 'exact', head: true })
        .like('slug', 'propuesta-%')
        .gte('creado_en', start.toISOString());
      if (error) throw new Error('Could not read daily proposal count');
      return count ?? 0;
    },
    async existingReportKeys(): Promise<Set<string>> {
      const { data, error } = await supabase
        .from('informes')
        .select('analisis')
        .order('creado_en', { ascending: false })
        .limit(200);
      if (error) throw new Error('Could not read existing report keys');
      const keys = new Set<string>();
      for (const row of data ?? []) {
        try {
          const parsed = JSON.parse(String(row.analisis ?? '{}')) as {
            source_url_key?: unknown;
            data_sources?: Array<{ source_url?: unknown }>;
          };
          if (typeof parsed.source_url_key === 'string') keys.add(parsed.source_url_key);
          if (Array.isArray(parsed.data_sources)) {
            for (const src of parsed.data_sources) {
              if (typeof src?.source_url === 'string') keys.add(src.source_url);
            }
          }
        } catch {
          // Ignore non-JSON rows.
        }
      }
      return keys;
    },
    async recordAttempt(attempt: EditorialAttemptRecord): Promise<void> {
      const { error } = await supabase.from('api_usage').insert({
        servicio: 'gemini',
        ruta: usageRoute,
        llamadas: 1,
        costo_estimado: 0,
        metadata: {
          operation,
          role: attempt.role,
          attempt: attempt.totalAttempt,
          pass_attempt: attempt.passAttempt,
        },
      });
      if (error) throw new Error('Could not record Gemini usage');
    },
    async persistPending(record: PendingEditorialRecord): Promise<{ id: string }> {
      if (record.estado !== 'pending') throw new Error('proposal_must_be_pending');
      const { data, error } = await supabase
        .from('informes')
        .insert({ slug: record.slug, titulo: record.titulo, analisis: record.analisis, estado: 'pending' })
        .select('id')
        .single();
      if (error || !data?.id) throw new Error('Could not persist proposal');
      return { id: String(data.id) };
    },
  };
}
