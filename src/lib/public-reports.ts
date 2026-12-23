import type { ClaseFuenteType, GeneroPeriodistico, TablaContrasteFila } from './editorial-schemas';
import type { Formato } from './editorial-validator';

export interface PublicReportSource {
  id: string;
  outlet: string;
  url: string;
  clase?: ClaseFuenteType;
  tituloCorto?: string;
  fechaDocumento?: string | null;
  revisadaPor?: string | null;
  revisadaEn?: string | null;
}

export interface PublicReportQuote {
  texto: string;
  url: string;
}

export interface PublicReportFigure {
  valor: string;
  unidad: string;
  periodo: string;
  base_comparativa: string | null;
  url: string;
}

export interface PublishedReport {
  id: string;
  slug: string;
  title: string;
  formato: Formato;
  genero: GeneroPeriodistico | null;
  bajada: string;
  titularAnalizado: string | null;
  parrafos: string[];
  tablaContraste: TablaContrasteFila[];
  criteriosAplicados: string[];
  criteriosExcluidos: string[];
  reportText: string;
  comparisonText: string;
  editor: string;
  approvedAt: string | null;
  publishedAt: string;
  queFalta: string;
  sources: PublicReportSource[];
  citas: PublicReportQuote[];
  cifras: PublicReportFigure[];
  discoveryAttribution: { name: string; url: string } | null;
  wordCount: number;
}

export interface RawInformeRow {
  id: string;
  slug: string;
  titulo: string;
  formato?: string | null;
  genero?: string | null;
  bajada?: string | null;
  analisis: string;
  aprobado_por?: string | null;
  aprobado_en?: string | null;
  publicado_en: string | null;
  creado_en: string;
}

function httpsUrl(value: unknown): value is string {
  if (typeof value !== 'string') return false;
  try { return new URL(value).protocol === 'https:'; } catch { return false; }
}

function validClase(value: unknown): value is ClaseFuenteType {
  return value === 'fuente_primaria' || value === 'cobertura_analizada' || value === 'contexto';
}

function validFormato(value: unknown): Formato {
  return value === 'nota_breve' ? 'nota_breve' : 'informe';
}

function validGenero(value: unknown): GeneroPeriodistico | null {
  switch (value) {
    case 'noticia_dura':
    case 'reportaje':
    case 'entrevista':
    case 'opinion':
    case 'gacetilla':
      return value;
    default:
      return null;
  }
}

/** Pure parser for stored informe JSON (supports structured PDF/genre format and legacy report_text). */
export function parsePublishedInforme(row: RawInformeRow): PublishedReport {
  let formato: Formato = validFormato(row.formato);
  let genero: GeneroPeriodistico | null = validGenero(row.genero);
  let bajada = typeof row.bajada === 'string' ? row.bajada.trim() : '';
  let titularAnalizado: string | null = null;
  let parrafos: string[] = [];
  let tablaContraste: TablaContrasteFila[] = [];
  let criteriosAplicados: string[] = [];
  let criteriosExcluidos: string[] = [];
  let reportText = row.analisis;
  let comparisonText = '';
  let editor = 'Redacción El Irónico';
  let queFalta = '';
  let sources: PublicReportSource[] = [];
  let citas: PublicReportQuote[] = [];
  let cifras: PublicReportFigure[] = [];
  let discoveryAttribution: { name: string; url: string } | null = null;

  try {
    const decoded = JSON.parse(row.analisis) as {
      formato?: unknown;
      genero?: unknown;
      bajada?: unknown;
      parrafos?: unknown;
      tabla_contraste?: unknown;
      criterios_aplicados?: unknown;
      criterios_excluidos?: unknown;
      report_text?: unknown;
      comparison_text?: unknown;
      editor?: unknown;
      notas_editor?: { genero?: unknown; titular_analizado?: unknown; que_falta?: unknown };
      fuentes?: unknown;
      data_sources?: unknown;
      citas?: unknown;
      cifras?: unknown;
      discovery_attribution?: unknown;
    };
    if (decoded && typeof decoded === 'object' && !Array.isArray(decoded)) {
      if (decoded.formato === 'informe' || decoded.formato === 'nota_breve') {
        formato = decoded.formato;
      }
      genero = genero ?? validGenero(decoded.genero) ?? validGenero(decoded.notas_editor?.genero);
      if (!bajada && typeof decoded.bajada === 'string') {
        bajada = decoded.bajada.trim();
      }
      if (decoded.notas_editor && typeof decoded.notas_editor.titular_analizado === 'string' && decoded.notas_editor.titular_analizado.trim()) {
        titularAnalizado = decoded.notas_editor.titular_analizado.trim();
      }
      if (Array.isArray(decoded.parrafos)) {
        parrafos = decoded.parrafos
          .filter((p): p is string => typeof p === 'string' && p.trim().length > 0)
          .map((p) => p.trim());
      }
      if (Array.isArray(decoded.tabla_contraste)) {
        tablaContraste = decoded.tabla_contraste
          .filter((item): item is TablaContrasteFila => (
            Boolean(item)
            && typeof item === 'object'
            && typeof (item as { dimension?: unknown }).dimension === 'string'
            && typeof (item as { medio?: unknown }).medio === 'string'
            && typeof (item as { evidencia?: unknown }).evidencia === 'string'
          ))
          .map((item) => ({
            dimension: item.dimension.trim(),
            medio: item.medio.trim(),
            evidencia: item.evidencia.trim(),
          }));
      }
      if (Array.isArray(decoded.criterios_aplicados)) {
        criteriosAplicados = decoded.criterios_aplicados.filter((c): c is string => typeof c === 'string' && c.trim().length > 0);
      }
      if (Array.isArray(decoded.criterios_excluidos)) {
        criteriosExcluidos = decoded.criterios_excluidos.filter((c): c is string => typeof c === 'string' && c.trim().length > 0);
      }
      if (typeof decoded.report_text === 'string' && decoded.report_text.trim()) {
        reportText = decoded.report_text.trim();
      } else if (parrafos.length > 0) {
        reportText = parrafos.join('\n\n');
      }
      if (parrafos.length === 0 && reportText.trim()) {
        parrafos = reportText.split(/\n{2,}|\n+/).map((p) => p.trim()).filter(Boolean);
      }
      if (typeof decoded.comparison_text === 'string') {
        comparisonText = decoded.comparison_text.trim();
      }
      if (typeof decoded.editor === 'string' && decoded.editor.trim()) {
        editor = decoded.editor.trim();
      }
      if (decoded.notas_editor && typeof decoded.notas_editor.que_falta === 'string') {
        queFalta = decoded.notas_editor.que_falta.trim();
      }

      if (Array.isArray(decoded.fuentes) && decoded.fuentes.length > 0) {
        sources = decoded.fuentes
          .filter((item): item is Record<string, unknown> => Boolean(item) && typeof item === 'object' && httpsUrl((item as { url?: unknown }).url))
          .map((item, idx) => ({
            id: `fuente-${idx + 1}`,
            outlet: typeof item.organismo_o_medio === 'string' && item.organismo_o_medio.trim() ? item.organismo_o_medio.trim() : 'Fuente',
            url: String(item.url),
            clase: validClase(item.clase) ? item.clase : undefined,
            tituloCorto: typeof item.titulo_corto === 'string' ? item.titulo_corto.trim() : undefined,
            fechaDocumento: typeof item.fecha_documento === 'string' ? item.fecha_documento : null,
            revisadaPor: typeof item.revisada_por === 'string' ? item.revisada_por : null,
            revisadaEn: typeof item.revisada_en === 'string' ? item.revisada_en : null,
          }));
      } else if (Array.isArray(decoded.data_sources)) {
        sources = decoded.data_sources
          .filter((item): item is Record<string, unknown> => (
            Boolean(item)
            && typeof item === 'object'
            && typeof (item as { id?: unknown }).id === 'string'
            && typeof (item as { outlet?: unknown }).outlet === 'string'
            && httpsUrl((item as { source_url?: unknown }).source_url)
          ))
          .map((item) => ({
            id: String(item.id),
            outlet: String(item.outlet),
            url: String(item.source_url),
            clase: validClase(item.clase) ? item.clase : undefined,
            tituloCorto: typeof item.titulo_corto === 'string' ? item.titulo_corto.trim() : undefined,
            fechaDocumento: typeof item.fecha_documento === 'string' ? item.fecha_documento : null,
            revisadaPor: typeof item.revisada_por === 'string' ? item.revisada_por : null,
            revisadaEn: typeof item.revisada_en === 'string' ? item.revisada_en : null,
          }));
      }

      if (Array.isArray(decoded.citas)) {
        citas = decoded.citas
          .filter((c): c is { texto: string; url: string } => Boolean(c) && typeof c === 'object' && typeof (c as { texto?: unknown }).texto === 'string' && httpsUrl((c as { url?: unknown }).url))
          .map((c) => ({ texto: c.texto.trim(), url: c.url }));
      }
      if (Array.isArray(decoded.cifras)) {
        cifras = decoded.cifras
          .filter((cf): cf is { valor: string; unidad: string; periodo: string; base_comparativa?: string | null; url: string } => (
            Boolean(cf) && typeof cf === 'object'
            && typeof (cf as { valor?: unknown }).valor === 'string'
            && typeof (cf as { unidad?: unknown }).unidad === 'string'
            && typeof (cf as { periodo?: unknown }).periodo === 'string'
            && httpsUrl((cf as { url?: unknown }).url)
          ))
          .map((cf) => ({
            valor: cf.valor,
            unidad: cf.unidad,
            periodo: cf.periodo,
            base_comparativa: typeof cf.base_comparativa === 'string' ? cf.base_comparativa : null,
            url: cf.url,
          }));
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
    parrafos = reportText.split(/\n{2,}|\n+/).map((p) => p.trim()).filter(Boolean);
  }

  const wordCount = reportText.trim().split(/\s+/u).filter(Boolean).length;
  return {
    id: String(row.id),
    slug: row.slug,
    title: row.titulo,
    formato,
    genero,
    bajada,
    titularAnalizado,
    parrafos,
    tablaContraste,
    criteriosAplicados,
    criteriosExcluidos,
    reportText,
    comparisonText,
    editor,
    approvedAt: typeof row.aprobado_en === 'string' ? row.aprobado_en : null,
    publishedAt: row.publicado_en ?? row.creado_en,
    queFalta,
    sources,
    citas,
    cifras,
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

export function formatShortDate(iso: string | null | undefined): string {
  if (!iso) return '';
  const date = new Date(iso.length === 10 ? `${iso}T00:00:00Z` : iso);
  if (Number.isNaN(date.getTime())) return iso;
  return new Intl.DateTimeFormat('es-AR', { dateStyle: 'medium', timeZone: 'UTC' }).format(date);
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
      .select('id,slug,titulo,formato,genero,bajada,analisis,aprobado_por,aprobado_en,publicado_en,creado_en')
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
    const db = createPublicSupabaseClient();
    const { data, error } = await db
      .from('informes')
      .select('id,slug,titulo,formato,genero,bajada,analisis,aprobado_por,aprobado_en,publicado_en,creado_en')
      .eq('estado', 'published')
      .eq('slug', slug)
      .maybeSingle();
    if (error || !data) return null;
    const report = parsePublishedInforme(data as RawInformeRow);

    if (report.sources.length === 0) {
      const { data: fuentesData } = await db
        .from('fuentes_informe')
        .select('id,url,clase,titulo_corto,organismo_o_medio,fecha_documento,revisada_por,revisada_en')
        .eq('informe_id', report.id);
      if (Array.isArray(fuentesData) && fuentesData.length > 0) {
        report.sources = fuentesData
          .filter((f) => httpsUrl(f.url))
          .map((f, idx) => ({
            id: String(f.id ?? `fuente-${idx + 1}`),
            outlet: String(f.organismo_o_medio ?? 'Fuente'),
            url: String(f.url),
            clase: validClase(f.clase) ? f.clase : undefined,
            tituloCorto: typeof f.titulo_corto === 'string' ? f.titulo_corto : undefined,
            fechaDocumento: typeof f.fecha_documento === 'string' ? f.fecha_documento : null,
            revisadaPor: typeof f.revisada_por === 'string' ? f.revisada_por : null,
            revisadaEn: typeof f.revisada_en === 'string' ? f.revisada_en : null,
          }));
      }
    }

    return report;
  } catch {
    return null;
  }
}
