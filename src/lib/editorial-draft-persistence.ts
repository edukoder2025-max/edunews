import 'server-only';

import { createAdminSupabaseClient } from './supabase-server';
import type { EditorialAttemptRecord } from './editorial-generation';
import type { PendingEditorialRecord } from './editorial-draft-service';

/** Writes only reviewed-by-rules drafts into the isolated editorial queue as pending. */
export async function persistGeneratedEditorialDraft(record: PendingEditorialRecord): Promise<{ id: string }> {
  if (record.estado !== 'pending') throw new Error('editorial_draft_must_be_pending');
  const { data, error } = await createAdminSupabaseClient()
    .from('informes')
    .insert({ slug: record.slug, titulo: record.titulo, analisis: record.analisis, estado: 'pending' })
    .select('id')
    .single();
  if (error || !data?.id) throw new Error('editorial_draft_persistence_failed');
  return { id: String(data.id) };
}

/** Records one initiated Gemini HTTP attempt in public.api_usage without secrets, prompts, or invented dollar costs. */
export async function recordEditorialGeminiAttempt(attempt: EditorialAttemptRecord): Promise<void> {
  const { error } = await createAdminSupabaseClient()
    .from('api_usage')
    .insert({
      servicio: 'gemini',
      ruta: '/api/admin/editorial/generate',
      llamadas: 1,
      costo_estimado: 0,
      metadata: {
        operation: 'editorial_draft_generation',
        role: attempt.role,
        attempt: attempt.totalAttempt,
        pass_attempt: attempt.passAttempt,
      },
    });
  if (error) throw new Error('editorial_usage_record_failed');
}
