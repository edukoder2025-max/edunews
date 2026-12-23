export interface PublicReportSource {
  id: string;
  outlet: string;
  url: string;
}

export interface PublishedReport {
  id: string;
  slug: string;
  title: string;
  reportText: string;
  comparisonText: string;
  publishedAt: string;
  sources: PublicReportSource[];
  discoveryAttribution: { name: string; url: string } | null;
  wordCount: number;
}

interface RawInformeRow {
  id: string;
  slug: string;
  titulo: string;
  analisis: string;
  publicado_en: string | null;
  creado_en: string;
}

function httpsUrl(value: unknown): value is string {
  if (typeof value !== 'string') return false;
  try { return new URL(value).protocol === 'https:'; } catch { return false; }
}

/** Pure parser for stored informe JSON; never throws on malformed rows. */
export function parsePublishedInforme(row: RawInformeRow): PublishedReport {
  let reportText = row.analisis;
  let comparisonText = '';
  let sources: PublicReportSource[] = [];
  let discoveryAttribution: { name: string; url: string } | null = null;
  try {
    const decoded = JSON.parse(row.analisis) as {
      report_text?: unknown;
      comparison_text?: unknown;
      data_sources?: unknown;
      discovery_attribution?: unknown;
    };
    if (decoded && typeof decoded === 'object' && !Array.isArray(decoded)) {
      if (typeof decoded.report_text === 'string' && decoded.report_text.trim()) {
        reportText = decoded.report_text.trim();
      }
      if (typeof decoded.comparison_text === 'string') {
        comparisonText = decoded.comparison_text.trim();
      }
      if (Array.isArray(decoded.data_sources)) {
        sources = decoded.data_sources
          .filter((item): item is { id: string; outlet: string; source_url: string } => (
            Boolean(item)
            && typeof item === 'object'
            && typeof (item as { id?: unknown }).id === 'string'
            && typeof (item as { outlet?: unknown }).outlet === 'string'
            && httpsUrl((item as { source_url?: unknown }).source_url)
          ))
          .map((item) => ({ id: item.id, outlet: item.outlet, url: item.source_url }));
      }
      if (decoded.discovery_attribution && typeof decoded.discovery_attribution === 'object') {
        const attr = decoded.discovery_attribution as { name?: unknown; url?: unknown };
        if (typeof attr.name === 'string' && httpsUrl(attr.url)) {
          discoveryAttribution = { name: attr.name, url: attr.url };
        }
      } else {
        const gdeltSrc = sources.find((s) => s.id === 'gdelt-project' || s.outlet.toLowerCase().includes('gdelt'));
        if (gdeltSrc) discoveryAttribution = { name: gdeltSrc.outlet, url: gdeltSrc.url };
      }
    }
  } catch {
    // Plain-text fallback when analisis is not JSON.
  }
  const wordCount = reportText.trim().split(/\s+/u).filter(Boolean).length;
  return {
    id: String(row.id),
    slug: row.slug,
    title: row.titulo,
    reportText,
    comparisonText,
    publishedAt: row.publicado_en ?? row.creado_en,
    sources,
    discoveryAttribution,
    wordCount,
  };
}

export function reportExcerpt(reportText: string, maxLength = 240): string {
  const clean = reportText.replace(/\s+/g, ' ').trim();
  return clean.length > maxLength ? `${clean.slice(0, maxLength).trimEnd()}…` : clean;
}

export function formatReportDate(iso: string): string {
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return '';
  return new Intl.DateTimeFormat('es-AR', { dateStyle: 'long' }).format(date);
}

export function readingMinutes(wordCount: number): number {
  return Math.max(1, Math.round(wordCount / 200));
}

function hasPublicSupabaseEnv(): boolean {
  return Boolean(process.env.SUPABASE_URL?.trim() && process.env.SUPABASE_ANON_KEY?.trim());
}

/** Public RLS-filtered read of published informes only (anon client). */
export async function listPublishedInformes(limit = 30): Promise<PublishedReport[]> {
  if (!hasPublicSupabaseEnv()) return [];
  try {
    const { createPublicSupabaseClient } = await import('./supabase-server');
    const { data, error } = await createPublicSupabaseClient()
      .from('informes')
      .select('id,slug,titulo,analisis,publicado_en,creado_en')
      .eq('estado', 'published')
      .order('publicado_en', { ascending: false, nullsFirst: false })
      .limit(limit);
    if (error || !data) return [];
    return (data as RawInformeRow[]).map(parsePublishedInforme);
  } catch {
    return [];
  }
}

export async function getPublishedInformeBySlug(slug: string): Promise<PublishedReport | null> {
  if (!hasPublicSupabaseEnv() || !/^[a-z0-9]+(?:-[a-z0-9]+)*$/.test(slug)) return null;
  try {
    const { createPublicSupabaseClient } = await import('./supabase-server');
    const { data, error } = await createPublicSupabaseClient()
      .from('informes')
      .select('id,slug,titulo,analisis,publicado_en,creado_en')
      .eq('estado', 'published')
      .eq('slug', slug)
      .maybeSingle();
    if (error || !data) return null;
    return parsePublishedInforme(data as RawInformeRow);
  } catch {
    return null;
  }
}
