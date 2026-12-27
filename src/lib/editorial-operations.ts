import { readFileSync, existsSync } from 'node:fs';
import { resolve } from 'node:path';
import type { SupabaseClient } from '@supabase/supabase-js';
import { computeOutletDistribution, type PublishedOutletWindowRecord } from './editorial-concentration';
import { evaluatePublishedInformesDryRun, type DryRunAuditRow, type DryRunInformeInput } from './editorial-dry-run-audit';
import { DEFAULT_EDITORIAL_OWNER_NAME, resolveEditorialContactEmail } from './seo-config';
import { listRecentPublishedOutletsFromClient } from './pipeline/supabase-repo-core';

export interface SiteHealthCheckItem {
  path: string;
  status: number | null;
  ok: boolean;
  metaLength: number;
  metaIssues: string[];
  hasOgTitle: boolean;
  robotsMeta: string | null;
}

export interface SiteHealthReport {
  checkedAt: string;
  baseUrl: string;
  semaforo: 'verde' | 'amarillo' | 'rojo';
  routesChecked: SiteHealthCheckItem[];
  sobreChecks: {
    hasHumanResponsible: boolean;
    hasContactInfo: boolean;
    issues: string[];
  };
  publishedAudit: DryRunAuditRow[];
  slugsADespublicar: Array<{ slug: string; titulo: string; motivos: string[] }>;
  slugsAVerificar: Array<{ slug: string; titulo: string; motivos: string[] }>;
  concentration: ReturnType<typeof computeOutletDistribution>;
  prioritizedFixes: string[];
  appliedChanges: false;
}

const META_SELF_PRAISE_RE =
  /\b(an[aá]lisis riguroso|rigurosa auditor[ií]a|auditor[ií]a rigurosa|m[aá]xima precisi[oó]n|investigaci[oó]n exhaustiva)\b/i;

function extractMetaDescription(html: string): string {
  const m =
    /<meta[^>]+name=["']description["'][^>]+content=["']([^"']*)["']/i.exec(html)
    ?? /<meta[^>]+content=["']([^"']*)["'][^>]+name=["']description["']/i.exec(html);
  return m?.[1]?.trim() ?? '';
}

function extractMetaByAttr(html: string, attr: 'property' | 'name', key: string): string | null {
  const re1 = new RegExp(`<meta[^>]+${attr}=["']${key}["'][^>]+content=["']([^"']*)["']`, 'i');
  const re2 = new RegExp(`<meta[^>]+content=["']([^"']*)["'][^>]+${attr}=["']${key}["']`, 'i');
  return (re1.exec(html)?.[1] ?? re2.exec(html)?.[1])?.trim() ?? null;
}

function inferTopicFromReport(titulo: string, slug: string): string {
  const text = `${titulo} ${slug}`.toLowerCase();
  if (/(salud|medicament|discapacidad|hospital|pami|anmat)/i.test(text)) return 'Salud';
  if (/(inflaci[oó]n|bcra|reservas|presupuest|consumo|indec|econom[ií]a|litio|tasas|ipc)/i.test(text)) {
    return 'Economía';
  }
  if (/(decreto|ley|congreso|desregulaci[oó]n|ministerio|agricultura|onu|eleccion|gobierno)/i.test(text)) {
    return 'Política';
  }
  return 'Sociedad y Otros';
}

export async function runSiteHealthAudit(
  db: SupabaseClient | null,
  options?: { baseUrl?: string; fetcher?: typeof fetch },
): Promise<SiteHealthReport> {
  const baseUrl = (options?.baseUrl || process.env.NEXT_PUBLIC_SITE_URL || 'https://elironico.com').replace(/\/$/, '');
  const fetcher = options?.fetcher ?? fetch;
  const targetPaths = [
    '/',
    '/informes',
    '/metodologia',
    '/sobre',
    '/correcciones',
    '/privacidad',
    '/terminos',
    '/contacto',
    '/apoyar',
    '/newsletter',
    '/robots.txt',
    '/sitemap.xml',
  ];

  const routesChecked: SiteHealthCheckItem[] = [];
  const prioritizedFixes: string[] = [];

  for (const path of targetPaths) {
    try {
      const res = await fetcher(`${baseUrl}${path}`, {
        method: 'GET',
        cache: 'no-store',
        signal: AbortSignal.timeout(8_000),
      });
      const text = await res.text();
      const isHtml = path !== '/robots.txt' && path !== '/sitemap.xml';
      const meta = isHtml ? extractMetaDescription(text) : '';
      const metaIssues: string[] = [];
      if (isHtml) {
        if (!meta) metaIssues.push('Falta meta description');
        else {
          if (meta.length > 155) metaIssues.push(`Meta description supera 155 caracteres (${meta.length})`);
          if (/(\.\.\.|…)$/u.test(meta)) metaIssues.push('Meta description cortada');
          if (META_SELF_PRAISE_RE.test(meta)) metaIssues.push('Meta description con autoelogio');
        }
      }
      const hasOgTitle = !isHtml || Boolean(extractMetaByAttr(text, 'property', 'og:title'));
      const robotsMeta = isHtml ? extractMetaByAttr(text, 'name', 'robots') : null;
      if (res.status !== 200) {
        prioritizedFixes.push(`[HTTP ${res.status}] Revisar disponibilidad de ${path}.`);
      }
      if (metaIssues.length > 0) {
        prioritizedFixes.push(`[SEO] ${path}: ${metaIssues.join('; ')}.`);
      }
      if (isHtml && !hasOgTitle) {
        prioritizedFixes.push(`[OG] Falta og:title en ${path}.`);
      }
      routesChecked.push({
        path,
        status: res.status,
        ok: res.status === 200,
        metaLength: meta.length,
        metaIssues,
        hasOgTitle,
        robotsMeta,
      });
    } catch {
      routesChecked.push({
        path,
        status: null,
        ok: false,
        metaLength: 0,
        metaIssues: ['Error de red al consultar ruta'],
        hasOgTitle: false,
        robotsMeta: null,
      });
      prioritizedFixes.push(`[Red] No se pudo verificar ${path} en ${baseUrl}.`);
    }
  }

  // Inspection of /sobre page content (local file + fetched HTML) to confirm human name + contact readiness
  const sobreIssues: string[] = [];
  let hasHumanResponsible = false;
  let hasContactInfo = false;
  const sobrePath = resolve(process.cwd(), 'src/app/sobre/page.tsx');
  if (existsSync(sobrePath)) {
    const sobreSrc = readFileSync(sobrePath, 'utf8');
    hasHumanResponsible =
      sobreSrc.includes(DEFAULT_EDITORIAL_OWNER_NAME)
      || /\bDEFAULT_EDITORIAL_OWNER_NAME\b/.test(sobreSrc)
      || /resolveEditorialOwnerName/i.test(sobreSrc);
    hasContactInfo =
      sobreSrc.includes('resolveEditorialContactEmail')
      || sobreSrc.includes(resolveEditorialContactEmail())
      || sobreSrc.includes('/contacto');
  }
  if (!hasHumanResponsible) sobreIssues.push('Falta nombre humano responsable en /sobre.');
  if (!hasContactInfo) sobreIssues.push('Falta canal de contacto directo en /sobre.');
  for (const issue of sobreIssues) prioritizedFixes.push(`[Transparencia] ${issue}`);

  let publishedAudit: DryRunAuditRow[] = [];
  let concentration = computeOutletDistribution([]);

  if (db) {
    const { data: pubRows } = await db
      .from('informes')
      .select('id,slug,titulo,formato,genero,genero_pieza,bajada,analisis,aprobado_por,publicado_en,creado_en,estado')
      .eq('estado', 'published')
      .order('publicado_en', { ascending: false })
      .limit(200);

    const ids = (pubRows ?? []).map((r) => String(r.id));
    const [fuentesRes, criticasRes] = ids.length
      ? await Promise.all([
          db.from('fuentes_informe').select('*').in('informe_id', ids),
          db.from('criticas_informe').select('*').in('informe_id', ids),
        ])
      : [{ data: [] }, { data: [] }];

    const inputs: DryRunInformeInput[] = (pubRows ?? []).map((r) => {
      const id = String(r.id);
      let parrafos: string[] = [];
      try {
        const parsed = JSON.parse(String(r.analisis ?? '{}')) as { parrafos?: unknown; report_text?: unknown };
        if (Array.isArray(parsed.parrafos)) {
          parrafos = parsed.parrafos.filter((x): x is string => typeof x === 'string');
        }
      } catch {
        parrafos = [];
      }
      return {
        id,
        slug: String(r.slug),
        titulo: String(r.titulo),
        formato: r.formato ? String(r.formato) : 'informe',
        genero: r.genero ? String(r.genero) : undefined,
        genero_pieza: r.genero_pieza ? String(r.genero_pieza) : null,
        bajada: typeof r.bajada === 'string' ? r.bajada : null,
        parrafos,
        fuentes: (fuentesRes.data ?? []).filter((f) => String(f.informe_id) === id),
        criticas: (criticasRes.data ?? []).filter((c) => String(c.informe_id) === id),
        publicado_en: typeof r.publicado_en === 'string' ? r.publicado_en : String(r.creado_en),
        estado: String(r.estado),
      };
    });

    publishedAudit = evaluatePublishedInformesDryRun(inputs);
    const recentOutlets = await listRecentPublishedOutletsFromClient(db, 30);
    concentration = computeOutletDistribution(recentOutlets);

    for (const row of publishedAudit) {
      if (row.recomendacion === 'despublicar') {
        prioritizedFixes.push(`[Publicados · Despublicar sugerido] ${row.slug}: ${row.motivos.join(' | ')}`);
      } else if (row.recomendacion === 'verificar') {
        prioritizedFixes.push(`[Publicados · Verificar] ${row.slug}: ${row.motivos.join(' | ')}`);
      }
    }
    if (concentration.warnings.length > 0) {
      prioritizedFixes.push(`[Concentración >40%] ${concentration.warnings.join(' · ')}`);
    }
  }

  const slugsADespublicar = publishedAudit
    .filter((r) => r.recomendacion === 'despublicar')
    .map((r) => ({ slug: r.slug, titulo: r.titulo, motivos: r.motivos }));
  const slugsAVerificar = publishedAudit
    .filter((r) => r.recomendacion === 'verificar')
    .map((r) => ({ slug: r.slug, titulo: r.titulo, motivos: r.motivos }));

  const hasRed =
    routesChecked.some((r) => !r.ok)
    || !hasHumanResponsible
    || !hasContactInfo
    || slugsADespublicar.length > 0;
  const hasYellow = prioritizedFixes.length > 0;

  return {
    checkedAt: new Date().toISOString(),
    baseUrl,
    semaforo: hasRed ? 'rojo' : hasYellow ? 'amarillo' : 'verde',
    routesChecked,
    sobreChecks: { hasHumanResponsible, hasContactInfo, issues: sobreIssues },
    publishedAudit,
    slugsADespublicar,
    slugsAVerificar,
    concentration,
    prioritizedFixes,
    appliedChanges: false,
  };
}

export interface VigiaCorrectionProposal {
  informeId: string;
  slug: string;
  titulo: string;
  publicadoEn: string;
  hallazgosCambio: Array<{
    clase: string;
    url: string;
    organismoOMedio: string;
    detalle: string;
  }>;
  textoCorreccionesSugerido: string;
}

export interface VigiaUnreachableSource {
  slug: string;
  url: string;
  organismoOMedio: string;
  motivo: string;
}

export async function scanPublishedCorrections(
  db: SupabaseClient,
  options?: { days?: number; fetcher?: typeof fetch; now?: Date },
): Promise<{
  checkedCount: number;
  proposals: VigiaCorrectionProposal[];
  unreachable: VigiaUnreachableSource[];
  ignoredDynamicLastModified: number;
  checkedAt: string;
}> {
  const days = options?.days ?? 30;
  const now = options?.now ?? new Date();
  const cutoff = new Date(now.getTime() - days * 24 * 60 * 60 * 1000).toISOString();
  const fetcher = options?.fetcher ?? fetch;
  const dynamicWindowMs = 15 * 60 * 1000;

  const { data: pubRows, error } = await db
    .from('informes')
    .select('id,slug,titulo,publicado_en,actualizado_en')
    .eq('estado', 'published')
    .gte('publicado_en', cutoff)
    .order('publicado_en', { ascending: false })
    .limit(50);

  if (error || !pubRows?.length) {
    return {
      checkedCount: 0,
      proposals: [],
      unreachable: [],
      ignoredDynamicLastModified: 0,
      checkedAt: now.toISOString(),
    };
  }

  const ids = pubRows.map((r) => String(r.id));
  const { data: fuentesRows } = await db
    .from('fuentes_informe')
    .select('informe_id,url,clase,organismo_o_medio,titulo_corto,fecha_documento')
    .in('informe_id', ids);

  const proposals: VigiaCorrectionProposal[] = [];
  const unreachable: VigiaUnreachableSource[] = [];
  let ignoredDynamicLastModified = 0;

  for (const row of pubRows) {
    const id = String(row.id);
    const slug = String(row.slug);
    const titulo = String(row.titulo);
    const pubIso = String(row.publicado_en ?? '');
    const pubMs = Date.parse(pubIso);
    const sources = (fuentesRows ?? []).filter((f) => String(f.informe_id) === id);
    const cambios: VigiaCorrectionProposal['hallazgosCambio'] = [];

    for (const src of sources) {
      const url = String(src.url ?? '');
      if (!/^https:\/\//i.test(url)) continue;
      try {
        const res = await fetcher(url, {
          method: 'HEAD',
          cache: 'no-store',
          signal: AbortSignal.timeout(6_000),
        });
        if (res.status === 404 || res.status === 410) {
          cambios.push({
            clase: String(src.clase),
            url,
            organismoOMedio: String(src.organismo_o_medio),
            detalle: `La URL respondió HTTP ${res.status} tras la publicación.`,
          });
          continue;
        }
        const lm = res.headers.get('last-modified');
        const lmMs = lm ? Date.parse(lm) : Number.NaN;
        if (!Number.isNaN(lmMs) && !Number.isNaN(pubMs)) {
          const dateHeader = res.headers.get('date');
          const dateHeaderMs = dateHeader ? Date.parse(dateHeader) : Number.NaN;
          const isDynamicNearServerDate =
            !Number.isNaN(dateHeaderMs) && Math.abs(dateHeaderMs - lmMs) <= dynamicWindowMs;
          const isDynamicNearNow = Math.abs(now.getTime() - lmMs) <= dynamicWindowMs;

          if (isDynamicNearServerDate || isDynamicNearNow) {
            ignoredDynamicLastModified += 1;
            continue;
          }

          if (lmMs > pubMs + 6 * 60 * 60 * 1000) {
            cambios.push({
              clase: String(src.clase),
              url,
              organismoOMedio: String(src.organismo_o_medio),
              detalle: `Encabezado Last-Modified (${new Date(lmMs).toISOString()}) posterior a la publicación (${pubIso.slice(0, 10)}) y estable frente a la hora de consulta.`,
            });
          }
        }
      } catch {
        unreachable.push({
          slug,
          url,
          organismoOMedio: String(src.organismo_o_medio),
          motivo: 'Timeout o error transitorio de red durante HEAD.',
        });
      }
    }

    if (cambios.length > 0) {
      const elapsedHours = !Number.isNaN(pubMs) ? (now.getTime() - pubMs) / 3_600_000 : null;
      const hitoSeguimiento =
        elapsedHours === null
          ? 'seguimiento'
          : elapsedHours <= 36
            ? '24h'
            : elapsedHours <= 96
              ? '3d'
              : '15d';
      const todayIso = now.toISOString().slice(0, 10);
      proposals.push({
        informeId: id,
        slug,
        titulo,
        publicadoEn: pubIso,
        hallazgosCambio: cambios,
        textoCorreccionesSugerido: `[Hito ${hitoSeguimiento}] Corregido el ${todayIso}: qué estaba mal y qué se cambió (borrador pendiente aprobación humana) — en "${titulo}" (/informes/${slug}) se detectaron cambios posteriores en ${cambios.map((c) => `${c.organismoOMedio} (${c.detalle})`).join('; ')}. Conservar versión anterior, publicar entrada en /correcciones y registrar análisis de causa raíz.`,
      });
    }
  }

  return {
    checkedCount: pubRows.length,
    proposals,
    unreachable,
    ignoredDynamicLastModified,
    checkedAt: now.toISOString(),
  };
}

export interface BalanceProtocolMetrics {
  informesPublicados: number;
  correccionesVentana: number;
  correccionesUltimos7Dias: number;
  hallazgosGravedadAlta: number;
  informesFallaronRobustez: number;
  tiempoMedioRevisionHoras: number | null;
  reglaBajadaActiva: boolean;
  motivoReglaBajada: string | null;
}

export interface BalanceReport {
  generatedAt: string;
  windowDays: number;
  concentrationPublished: ReturnType<typeof computeOutletDistribution>;
  candidatasPorMedio: Record<string, number>;
  distribucionPorTema: Record<string, number>;
  distribucionPorGravedad: { alta: number; media: number; baja: number };
  proporcionConsistenteVsHallazgos: {
    consistentes: number;
    conHallazgos: number;
    porcentajeConHallazgos: number;
    alertaSesgoSeleccion: boolean;
  };
  metricasProtocolo: BalanceProtocolMetrics;
  sugerenciaProximaSemana: string[];
}

export async function evaluateWeeklyBalance(
  db: SupabaseClient,
  options?: { days?: number; now?: Date },
): Promise<BalanceReport> {
  const days = options?.days ?? 28;
  const now = options?.now ?? new Date();
  const cutoff = new Date(now.getTime() - days * 24 * 60 * 60 * 1000).toISOString();
  const cutoff7d = new Date(now.getTime() - 7 * 24 * 60 * 60 * 1000).toISOString();

  const recentPublished: PublishedOutletWindowRecord[] = await listRecentPublishedOutletsFromClient(db, days);
  const concentrationPublished = computeOutletDistribution(recentPublished, { now, windowDays: days });

  const [{ data: infRows }, { data: execRows }, { data: halRows }, revRes] = await Promise.all([
    db.from('informes').select('id,slug,titulo,publicado_en').eq('estado', 'published').gte('publicado_en', cutoff),
    db
      .from('pipeline_ejecuciones')
      .select('id,medio,titular_pieza,estado,creado_en,aprobado_en,encuadre')
      .gte('creado_en', cutoff),
    db.from('pipeline_hallazgos').select('ejecucion_id,tipo,gravedad,validado_en_codigo').gte('creado_en', cutoff),
    db
      .from('revisiones')
      .select('decision,creado_en')
      .gte('creado_en', cutoff)
      .in('decision', ['unpublish', 'changes_requested']),
  ]);

  const candidatasPorMedio: Record<string, number> = {};
  let informesFallaronRobustez = 0;
  const reviewDurationsHours: number[] = [];
  for (const e of execRows ?? []) {
    const m = String(e.medio ?? 'Sin medio');
    candidatasPorMedio[m] = (candidatasPorMedio[m] ?? 0) + 1;

    const estado = String(e.estado ?? '');
    const enc = (e.encuadre && typeof e.encuadre === 'object' ? e.encuadre : {}) as Record<string, unknown>;
    const pruebas = enc.pruebas_robustez && typeof enc.pruebas_robustez === 'object'
      ? (enc.pruebas_robustez as Record<string, { resultado?: string }>)
      : null;
    const anyFailedTest = pruebas
      ? Object.values(pruebas).some((p) => p?.resultado === 'falla')
      : false;
    if (estado === 'sin_hallazgos' || anyFailedTest) {
      informesFallaronRobustez += 1;
    }

    if (typeof e.creado_en === 'string' && typeof e.aprobado_en === 'string') {
      const startMs = Date.parse(e.creado_en);
      const endMs = Date.parse(e.aprobado_en);
      if (!Number.isNaN(startMs) && !Number.isNaN(endMs) && endMs >= startMs) {
        reviewDurationsHours.push((endMs - startMs) / 3_600_000);
      }
    }
  }

  const distribucionPorTema: Record<string, number> = {};
  for (const r of infRows ?? []) {
    const topic = inferTopicFromReport(String(r.titulo ?? ''), String(r.slug ?? ''));
    distribucionPorTema[topic] = (distribucionPorTema[topic] ?? 0) + 1;
  }

  const gravCounts = { alta: 0, media: 0, baja: 0 };
  let consistentes = 0;
  let conHallazgos = 0;
  for (const h of halRows ?? []) {
    if (!h.validado_en_codigo) continue;
    const g = String(h.gravedad) as 'alta' | 'media' | 'baja';
    if (g in gravCounts) gravCounts[g] += 1;
    if (h.tipo === 'consistente') consistentes += 1;
    else conHallazgos += 1;
  }

  const totalValidatedFindings = consistentes + conHallazgos;
  const pctHallazgos = totalValidatedFindings > 0 ? Math.round((conHallazgos / totalValidatedFindings) * 100) : 0;
  // Protocolo de Redacción Profunda: si más de la mitad (> 50 %) de los informes son críticos, avisa posible sesgo de selección.
  const alertaSesgoSeleccion = totalValidatedFindings >= 2 && pctHallazgos > 50;

  const revRows = Array.isArray(revRes?.data) ? revRes.data : [];
  const correccionesVentana = revRows.length;
  const correccionesUltimos7Dias = revRows.filter(
    (r) => typeof r.creado_en === 'string' && r.creado_en >= cutoff7d,
  ).length;
  const tiempoMedioRevisionHoras =
    reviewDurationsHours.length > 0
      ? Math.round((reviewDurationsHours.reduce((a, b) => a + b, 0) / reviewDurationsHours.length) * 10) / 10
      : null;

  const reglaBajadaActiva = correccionesUltimos7Dias > 1;
  const motivoReglaBajada = reglaBajadaActiva
    ? `Se registraron ${correccionesUltimos7Dias} correcciones en los últimos 7 días (> 1): ritmo bajado automáticamente a 1 por día hasta cumplir 7 días sin correcciones y confirmación humana.`
    : null;

  const sugerencias: string[] = [];
  if (concentrationPublished.blockedOutlets.length > 0) {
    sugerencias.push(
      `Evitar piezas nuevas de ${concentrationPublished.blockedOutlets.join(', ')} hasta equilibrar por debajo del 40 %.`,
    );
  }
  if (alertaSesgoSeleccion) {
    sugerencias.push(
      `Más de la mitad de los análisis recientes son críticos (${pctHallazgos} % > 50 %): posible sesgo de selección. Incorporar coberturas consistentes con fuentes primarias.`,
    );
  }
  if (reglaBajadaActiva && motivoReglaBajada) {
    sugerencias.push(motivoReglaBajada);
  }
  const missingTopics = ['Política', 'Economía', 'Salud', 'Sociedad y Otros'].filter(
    (t) => (distribucionPorTema[t] ?? 0) === 0,
  );
  if (missingTopics.length > 0) {
    sugerencias.push(`Temas sin cobertura reciente: priorizar 1 pieza de ${missingTopics.slice(0, 2).join(' o ')}.`);
  }
  sugerencias.push(
    'Recordatorio de ritmo (Protocolo de Redacción Profunda): fase inicial 1/día; objetivo hasta 2/día a las 12:00 y 18:00 ART con >= 4 h de separación y cuarentena mínima de 3 h.',
  );

  return {
    generatedAt: now.toISOString(),
    windowDays: days,
    concentrationPublished,
    candidatasPorMedio,
    distribucionPorTema,
    distribucionPorGravedad: gravCounts,
    proporcionConsistenteVsHallazgos: {
      consistentes,
      conHallazgos,
      porcentajeConHallazgos: pctHallazgos,
      alertaSesgoSeleccion,
    },
    metricasProtocolo: {
      informesPublicados: (infRows ?? []).length,
      correccionesVentana,
      correccionesUltimos7Dias,
      hallazgosGravedadAlta: gravCounts.alta,
      informesFallaronRobustez,
      tiempoMedioRevisionHoras,
      reglaBajadaActiva,
      motivoReglaBajada,
    },
    sugerenciaProximaSemana: sugerencias,
  };
}

export interface WeeklyNewsletterDraft {
  generatedAt: string;
  windowStart: string;
  windowEnd: string;
  estado: 'pendiente_humano';
  tresHallazgosConDatos: Array<{
    titulo: string;
    slug: string;
    medioAnalizado: string;
    dato: string;
    fuenteUrl: string;
  }>;
  medioConMasAciertosDocumentables: {
    medio: string;
    aciertosConsistentes: number;
    nota: string;
  };
  correccionOCambioNotable: string;
  opinionEditorial: string;
}

export async function buildWeeklyNewsletterDraft(
  db: SupabaseClient,
  options?: { now?: Date },
): Promise<WeeklyNewsletterDraft> {
  const now = options?.now ?? new Date();
  const start = new Date(now.getTime() - 7 * 24 * 60 * 60 * 1000);
  const cutoff = start.toISOString();

  const { data: pubRows } = await db
    .from('informes')
    .select('id,slug,titulo,bajada,publicado_en,ejecucion_pipeline_id')
    .eq('estado', 'published')
    .gte('publicado_en', cutoff)
    .order('publicado_en', { ascending: false })
    .limit(20);

  const ids = (pubRows ?? []).map((r) => String(r.id));
  const [{ data: critRows }, { data: srcRows }, { data: revRows }, { data: consistRows }] = await Promise.all([
    ids.length ? db.from('criticas_informe').select('informe_id,dato_correcto,fuente_donde_se_comprueba').in('informe_id', ids) : Promise.resolve({ data: [] }),
    ids.length ? db.from('fuentes_informe').select('informe_id,clase,organismo_o_medio').in('informe_id', ids) : Promise.resolve({ data: [] }),
    db.from('revisiones').select('decision,nota,creado_en').gte('creado_en', cutoff).in('decision', ['unpublish', 'changes_requested']).order('creado_en', { ascending: false }).limit(5),
    db.from('pipeline_hallazgos').select('ejecucion_id,tipo,validado_en_codigo').eq('tipo', 'consistente').eq('validado_en_codigo', true).gte('creado_en', cutoff),
  ]);

  const tresHallazgosConDatos = (pubRows ?? []).slice(0, 3).map((row) => {
    const id = String(row.id);
    const crit = (critRows ?? []).find((c) => String(c.informe_id) === id);
    const cov = (srcRows ?? []).find((s) => String(s.informe_id) === id && s.clase === 'cobertura_analizada');
    return {
      titulo: String(row.titulo),
      slug: String(row.slug),
      medioAnalizado: String(cov?.organismo_o_medio ?? 'Medio analizado'),
      dato: String(crit?.dato_correcto ?? row.bajada ?? ''),
      fuenteUrl: String(crit?.fuente_donde_se_comprueba ?? `https://elironico.com/informes/${row.slug}`),
    };
  });

  // Identify outlet with consistent verified hits in pipeline_hallazgos or fewest high-severity findings
  const execIds = Array.from(new Set((consistRows ?? []).map((c) => String(c.ejecucion_id))));
  let medioTop = 'Sin registros consistentes suficientes esta semana';
  let aciertosTop = 0;
  if (execIds.length > 0) {
    const { data: exData } = await db.from('pipeline_ejecuciones').select('id,medio').in('id', execIds);
    const counts = new Map<string, number>();
    for (const ex of exData ?? []) {
      const m = String(ex.medio);
      counts.set(m, (counts.get(m) ?? 0) + 1);
    }
    for (const [m, c] of counts.entries()) {
      if (c > aciertosTop) {
        medioTop = m;
        aciertosTop = c;
      }
    }
  }

  const notableRev = revRows?.[0];
  const correccionOCambioNotable = notableRev
    ? `${String(notableRev.nota)} (${String(notableRev.creado_en).slice(0, 10)})`
    : 'Sin cambios ni rectificaciones registradas en los informes publicados de los últimos 7 días.';

  return {
    generatedAt: now.toISOString(),
    windowStart: cutoff.slice(0, 10),
    windowEnd: now.toISOString().slice(0, 10),
    estado: 'pendiente_humano',
    tresHallazgosConDatos,
    medioConMasAciertosDocumentables: {
      medio: medioTop,
      aciertosConsistentes: aciertosTop,
      nota:
        aciertosTop > 0
          ? `${medioTop} acumuló ${aciertosTop} verificación(es) consistente(s) contra fuente primaria en la semana.`
          : 'No hubo verificaciones consistentes acumuladas esta semana; revisar equilibrio antes de publicar el resumen.',
    },
    correccionOCambioNotable,
    opinionEditorial:
      'Para completar por el editor: [espacio reservado de 2 a 3 líneas con valoración editorial de Israel Sarmiento antes de enviar].',
  };
}
