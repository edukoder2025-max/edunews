import {
  esNombreRevisorHumano,
  GENERO_PIEZA_DEFINICIONES,
  GeneroPiezaSchema,
  normalizeTablaContrasteRow,
  type ClaseFuenteType,
  type GeneroPeriodistico,
  type GeneroPieza,
  type TablaContrasteFila,
} from './editorial-schemas';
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
  generoPieza?: GeneroPieza | null;
  bajada: string;
  metaDescripcion?: string | null;
  titularAnalizado: string | null;
  parrafos: string[];
  tablaContraste: TablaContrasteFila[];
  criteriosAplicados: string[];
  criteriosExcluidos: string[];
  etiquetaEditorial?: 'Informe verificado' | 'Informe' | 'Nota breve' | null;
  documentoClaveInaccesible?: boolean;
  documentosInaccesibles?: string[];
  reportText: string;
  comparisonText: string;
  editor: string;
  approvedAt: string | null;
  publishedAt: string;
  queFalta: string;
  omisionesVerificadas?: string[];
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
  genero_pieza?: string | null;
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
  return (
    value === 'fuente_primaria'
    || value === 'fuente_declarativa'
    || value === 'cobertura_analizada'
    || value === 'contexto'
  );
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

function validGeneroPieza(value: unknown): GeneroPieza | null {
  const check = GeneroPiezaSchema.safeParse(value);
  return check.success ? check.data : null;
}

export interface PartitionedReportSources {
  primarySources: PublicReportSource[];
  coverageSources: PublicReportSource[];
  contextSources: PublicReportSource[];
}

/** Separa estrictamente fuentes primarias de coberturas analizadas (medios) y contexto. */
export function partitionReportSources(sources: readonly PublicReportSource[]): PartitionedReportSources {
  const primarySources: PublicReportSource[] = [];
  const coverageSources: PublicReportSource[] = [];
  const contextSources: PublicReportSource[] = [];
  for (const source of sources) {
    if (source.clase === 'fuente_primaria') {
      primarySources.push(source);
    } else if (source.clase === 'cobertura_analizada') {
      coverageSources.push(source);
    } else {
      contextSources.push(source);
    }
  }
  return { primarySources, coverageSources, contextSources };
}

/** Comprueba que no falte abrir un documento o anexo clave durante la verificación. */
export function hasAccessibleKeyDocuments(report: PublishedReport): boolean {
  if (report.documentoClaveInaccesible === true) return false;
  if (Array.isArray(report.documentosInaccesibles) && report.documentosInaccesibles.length > 0) return false;
  if (report.etiquetaEditorial === 'Informe') return false;
  return true;
}

/** Comprueba que el informe cuente con al menos una fuente primaria real revisada por una persona humana (Reglas 3a, 3f y documento clave accesible). */
export function hasVerifiedPrimarySources(report: PublishedReport): boolean {
  if (!hasAccessibleKeyDocuments(report)) return false;
  const { primarySources } = partitionReportSources(report.sources);
  return primarySources.some((s) => esNombreRevisorHumano(s.revisadaPor));
}

/** Comprueba que la revisión atribuida al informe pertenezca a una persona humana real (Regla 3f). */
export function hasVerifiedHumanReview(report: PublishedReport): boolean {
  return hasVerifiedPrimarySources(report);
}

export function publicGeneroLabel(genero: GeneroPeriodistico | null | undefined): string | null {
  switch (genero) {
    case 'noticia_dura': return 'Noticia';
    case 'reportaje': return 'Reportaje';
    case 'entrevista': return 'Entrevista';
    case 'opinion': return 'Opinión';
    case 'gacetilla': return 'Gacetilla';
    default: return null;
  }
}

export function generoPiezaLabel(generoPieza: GeneroPieza | null | undefined): string | null {
  if (!generoPieza) return null;
  if (generoPieza === 'noticia_dura') return 'Noticia';
  return GENERO_PIEZA_DEFINICIONES[generoPieza].label;
}

const META_SELF_PRAISE_RE = /\b(an[aá]lisis riguroso|rigurosa auditor[ií]a|auditor[ií]a rigurosa|máxima precisi[oó]n|investigaci[oó]n exhaustiva)\b/gi;

/** Construye una meta descripción como oración completa de hasta 155 caracteres y sin autoelogios. */
export function buildMetaDescription(
  preferred: string | null | undefined,
  fallback: string,
  maxLength = 155,
): string {
  const raw = ((preferred && preferred.trim()) ? preferred : fallback)
    .replace(META_SELF_PRAISE_RE, 'análisis documental')
    .replace(/\s+/g, ' ')
    .trim();
  if (!raw) {
    return 'Un lector compara lo que dicen las noticias con los documentos oficiales, con todas las fuentes a la vista.';
  }
  const cleanMax = Math.max(40, Math.min(155, maxLength));
  const ensureSentence = (text: string) => {
    const trimmed = text.replace(/[,:;…\s]+$/u, '').trim();
    if (!trimmed) return '';
    return /[.!?]$/u.test(trimmed) ? trimmed : `${trimmed}.`;
  };
  const direct = ensureSentence(raw);
  if (direct.length <= cleanMax) return direct;

  // Buscar primera oración completa que entre dentro de cleanMax.
  const sentences = raw.split(/(?<=[.!?])\s+/u);
  let acc = '';
  for (const s of sentences) {
    const candidate = acc ? `${acc} ${s}` : s;
    if (candidate.length <= cleanMax) {
      acc = candidate;
    } else {
      break;
    }
  }
  if (acc.length >= 45 && acc.length <= cleanMax) return ensureSentence(acc);

  // Recortar en límite de palabra reservando 1 carácter para el punto final.
  const cut = raw.slice(0, cleanMax - 1).replace(/\s+\S*$/u, '').trim();
  const finalized = ensureSentence(cut || raw.slice(0, cleanMax - 1));
  return finalized.length <= cleanMax ? finalized : `${finalized.slice(0, cleanMax - 1).trimEnd()}.`;
}

/** Pure parser for stored informe JSON (supports structured PDF/genre format and legacy report_text). */
export function parsePublishedInforme(row: RawInformeRow): PublishedReport {
  let formato: Formato = validFormato(row.formato);
  let genero: GeneroPeriodistico | null = validGenero(row.genero);
  let generoPieza: GeneroPieza | null = validGeneroPieza(row.genero_pieza);
  let bajada = typeof row.bajada === 'string' ? row.bajada.trim() : '';
  let decodedMeta: string | null = null;
  let titularAnalizado: string | null = null;
  let parrafos: string[] = [];
  let tablaContraste: TablaContrasteFila[] = [];
  let criteriosAplicados: string[] = [];
  let criteriosExcluidos: string[] = [];
  let reportText = row.analisis;
  let comparisonText = '';
  let editor = '';
  let queFalta = '';
  let omisionesVerificadas: string[] | undefined;
  let sources: PublicReportSource[] = [];
  let citas: PublicReportQuote[] = [];
  let cifras: PublicReportFigure[] = [];
  let discoveryAttribution: { name: string; url: string } | null = null;
  let etiquetaEditorial: PublishedReport['etiquetaEditorial'] = null;
  let documentoClaveInaccesible = false;
  let documentosInaccesibles: string[] = [];

  try {
    const decoded = JSON.parse(row.analisis) as {
      formato?: unknown;
      etiqueta_editorial?: unknown;
      documento_clave_inaccesible?: unknown;
      documentos_inaccesibles?: unknown;
      omisiones_verificadas?: unknown;
      genero?: unknown;
      genero_pieza?: unknown;
      bajada?: unknown;
      meta_descripcion?: unknown;
      parrafos?: unknown;
      tabla_contraste?: unknown;
      criterios_aplicados?: unknown;
      criterios_excluidos?: unknown;
      report_text?: unknown;
      comparison_text?: unknown;
      editor?: unknown;
      notas_editor?: { genero?: unknown; genero_pieza?: unknown; titular_analizado?: unknown; que_falta?: unknown };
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
      if (
        decoded.etiqueta_editorial === 'Informe verificado'
        || decoded.etiqueta_editorial === 'Informe'
        || decoded.etiqueta_editorial === 'Nota breve'
      ) {
        etiquetaEditorial = decoded.etiqueta_editorial;
      }
      if (typeof decoded.documento_clave_inaccesible === 'boolean') {
        documentoClaveInaccesible = decoded.documento_clave_inaccesible;
      }
      if (Array.isArray(decoded.documentos_inaccesibles)) {
        documentosInaccesibles = decoded.documentos_inaccesibles.filter(
          (d): d is string => typeof d === 'string' && d.trim().length > 0,
        );
      }
      if (Array.isArray(decoded.omisiones_verificadas)) {
        omisionesVerificadas = decoded.omisiones_verificadas
          .filter((o): o is string => typeof o === 'string' && o.trim().length > 0)
          .map((o) => o.trim());
      }
      genero = genero ?? validGenero(decoded.genero) ?? validGenero(decoded.notas_editor?.genero);
      generoPieza = generoPieza ?? validGeneroPieza(decoded.genero_pieza) ?? validGeneroPieza(decoded.notas_editor?.genero_pieza);
      if (!bajada && typeof decoded.bajada === 'string') {
        bajada = decoded.bajada.trim();
      }
      if (typeof decoded.meta_descripcion === 'string' && decoded.meta_descripcion.trim()) {
        decodedMeta = decoded.meta_descripcion.trim();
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
          .map((item) => {
            const legacy = normalizeTablaContrasteRow(item);
            if (legacy) return legacy;
            if (item && typeof item === 'object' && !Array.isArray(item)) {
              const obj = item as Record<string, unknown>;
              const af = typeof obj.afirmacion === 'string' ? obj.afirmacion.trim() : '';
              const doc = typeof obj.documento === 'string' ? obj.documento.trim() : '';
              const est = typeof obj.estado === 'string' ? obj.estado.trim() : '';
              if (af && doc) {
                return {
                  dimension: est || 'Contraste',
                  lo_que_dice_el_medio: af,
                  evidencia: doc,
                };
              }
            }
            return null;
          })
          .filter((item): item is TablaContrasteFila => item !== null);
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
    generoPieza,
    bajada,
    metaDescripcion: typeof (row as { meta_descripcion?: unknown }).meta_descripcion === 'string'
      ? String((row as { meta_descripcion?: unknown }).meta_descripcion)
      : (typeof decodedMeta === 'string' ? decodedMeta : null),
    titularAnalizado,
    parrafos,
    tablaContraste,
    criteriosAplicados,
    criteriosExcluidos,
    etiquetaEditorial,
    documentoClaveInaccesible,
    documentosInaccesibles,
    reportText,
    comparisonText,
    editor,
    approvedAt: typeof row.aprobado_en === 'string' ? row.aprobado_en : null,
    publishedAt: row.publicado_en ?? row.creado_en,
    queFalta,
    ...(omisionesVerificadas !== undefined ? { omisionesVerificadas } : {}),
    sources,
    citas,
    cifras,
    discoveryAttribution,
    wordCount,
  };
}

const NO_OMISSIONS_PLACEHOLDER_RE =
  /^(?:sin\s+omisiones(?:\s+verificadas)?|no\s+(?:se\s+detectaron|hay|constan)\s+omisiones|ninguna\s+omisi[oó]n|contraste\s+documental\s+enlazado)\.?$/i;

/** Regla estricta: la sección "Qué quedó afuera" solo se muestra cuando existen omisiones verificadas. */
export function hasVerifiedOmissions(report: Pick<PublishedReport, 'queFalta' | 'omisionesVerificadas'>): boolean {
  if (Array.isArray(report.omisionesVerificadas)) {
    return report.omisionesVerificadas.some((o) => o.trim().length > 0 && !NO_OMISSIONS_PLACEHOLDER_RE.test(o.trim()));
  }
  const clean = (report.queFalta ?? '').trim();
  return clean.length > 0 && !NO_OMISSIONS_PLACEHOLDER_RE.test(clean);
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
    const db = createPublicSupabaseClient();
    const { data, error } = await db
      .from('informes')
      .select('id,slug,titulo,formato,genero,genero_pieza,bajada,analisis,aprobado_por,aprobado_en,publicado_en,creado_en')
      .eq('estado', 'published')
      .order('publicado_en', { ascending: false, nullsFirst: false })
      .limit(limit);
    if (error || !data) return [];
    const reports = (data as RawInformeRow[]).map(parsePublishedInforme);
    const ids = reports.map((r) => r.id);
    if (ids.length > 0) {
      const { data: fuentesRows } = await db
        .from('fuentes_informe')
        .select('id,informe_id,url,clase,titulo_corto,organismo_o_medio,fecha_documento,revisada_por,revisada_en')
        .in('informe_id', ids);
      if (Array.isArray(fuentesRows) && fuentesRows.length > 0) {
        const byInforme = new Map<string, PublicReportSource[]>();
        for (const f of fuentesRows) {
          if (!httpsUrl(f.url)) continue;
          const informeId = String(f.informe_id);
          const list = byInforme.get(informeId) ?? [];
          list.push({
            id: String(f.id),
            outlet: String(f.organismo_o_medio ?? 'Fuente'),
            url: String(f.url),
            clase: validClase(f.clase) ? f.clase : undefined,
            tituloCorto: typeof f.titulo_corto === 'string' ? f.titulo_corto : undefined,
            fechaDocumento: typeof f.fecha_documento === 'string' ? f.fecha_documento : null,
            revisadaPor: typeof f.revisada_por === 'string' ? f.revisada_por : null,
            revisadaEn: typeof f.revisada_en === 'string' ? f.revisada_en : null,
          });
          byInforme.set(informeId, list);
        }
        for (const report of reports) {
          const dbSources = byInforme.get(report.id);
          if (dbSources && dbSources.length > 0) {
            report.sources = dbSources;
          }
        }
      }
    }
    return reports;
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
      .select('id,slug,titulo,formato,genero,genero_pieza,bajada,analisis,aprobado_por,aprobado_en,publicado_en,creado_en')
      .eq('estado', 'published')
      .eq('slug', slug)
      .maybeSingle();
    if (error || !data) return null;
    const report = parsePublishedInforme(data as RawInformeRow);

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

    return report;
  } catch {
    return null;
  }
}
