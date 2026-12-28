export interface PublicCorrectionItem {
  id: string;
  informeId: string;
  informeSlug: string | null;
  informeTitulo: string | null;
  nota: string;
  fecha: string;
}

interface RawCorrectionRow {
  id: unknown;
  informe_id: unknown;
  nota: unknown;
  publicado_en: unknown;
  creado_en: unknown;
  informes?: { slug?: unknown; titulo?: unknown; estado?: unknown } | Array<{ slug?: unknown; titulo?: unknown; estado?: unknown }> | null;
}

function hasPublicSupabaseEnv(): boolean {
  return Boolean(process.env.SUPABASE_URL?.trim() && process.env.SUPABASE_ANON_KEY?.trim());
}

function normalizeCorrectionRow(row: RawCorrectionRow): PublicCorrectionItem | null {
  const id = typeof row.id === 'string' && row.id.trim() ? row.id.trim() : null;
  const informeId = typeof row.informe_id === 'string' && row.informe_id.trim() ? row.informe_id.trim() : null;
  const nota = typeof row.nota === 'string' && row.nota.trim() ? row.nota.trim() : null;
  const fecha = typeof row.publicado_en === 'string' && row.publicado_en.trim()
    ? row.publicado_en.trim()
    : (typeof row.creado_en === 'string' && row.creado_en.trim() ? row.creado_en.trim() : null);
  if (!id || !informeId || !nota || !fecha) return null;

  const joined = Array.isArray(row.informes) ? row.informes[0] : row.informes;
  const informeSlug = joined && typeof joined.slug === 'string' && joined.slug.trim() ? joined.slug.trim() : null;
  const informeTitulo = joined && typeof joined.titulo === 'string' && joined.titulo.trim() ? joined.titulo.trim() : null;

  return {
    id,
    informeId,
    informeSlug,
    informeTitulo,
    nota,
    fecha,
  };
}

/** Returns the most recent correction ISO date from a list, sorting defensively descending. */
export function getLatestCorrectionDate(items: readonly PublicCorrectionItem[]): string | null {
  if (!items.length) return null;
  const sorted = [...items].sort((a, b) => Date.parse(b.fecha) - Date.parse(a.fecha));
  return sorted[0]?.fecha ?? null;
}

/** Public RLS-filtered read of published corrections (uses existing public.correcciones table). */
export async function listPublishedCorrections(limit = 50): Promise<PublicCorrectionItem[]> {
  if (!hasPublicSupabaseEnv()) return [];
  try {
    const { createPublicSupabaseClient } = await import('./supabase-server');
    const db = createPublicSupabaseClient();
    const { data, error } = await db
      .from('correcciones')
      .select('id,informe_id,nota,publicado_en,creado_en,informes(slug,titulo,estado)')
      .eq('estado', 'published')
      .order('publicado_en', { ascending: false, nullsFirst: false })
      .order('creado_en', { ascending: false })
      .limit(limit);
    if (error || !Array.isArray(data)) return [];
    return (data as RawCorrectionRow[])
      .map(normalizeCorrectionRow)
      .filter((item): item is PublicCorrectionItem => item !== null)
      .sort((a, b) => Date.parse(b.fecha) - Date.parse(a.fecha));
  } catch {
    return [];
  }
}

/** Public RLS-filtered read of published corrections for a single informe. */
export async function listPublishedCorrectionsForInforme(informeId: string): Promise<PublicCorrectionItem[]> {
  if (!hasPublicSupabaseEnv() || !informeId.trim()) return [];
  try {
    const { createPublicSupabaseClient } = await import('./supabase-server');
    const db = createPublicSupabaseClient();
    const { data, error } = await db
      .from('correcciones')
      .select('id,informe_id,nota,publicado_en,creado_en,informes(slug,titulo,estado)')
      .eq('informe_id', informeId)
      .eq('estado', 'published')
      .order('publicado_en', { ascending: false, nullsFirst: false })
      .order('creado_en', { ascending: false })
      .limit(20);
    if (error || !Array.isArray(data)) return [];
    return (data as RawCorrectionRow[])
      .map(normalizeCorrectionRow)
      .filter((item): item is PublicCorrectionItem => item !== null)
      .sort((a, b) => Date.parse(b.fecha) - Date.parse(a.fecha));
  } catch {
    return [];
  }
}
