import { createHash } from 'node:crypto';
import feeds from '../../../feeds.json';
import {
  evaluatePublicationConcentration,
  normalizeOutletKey,
  type PublishedOutletWindowRecord,
} from '../editorial-concentration';
import { assertSafePublicHttpsUrl } from '../editorial-preanalysis';
import { sanitizeSourceUrl } from '../editorial-schemas';
import { sanitizeUntrustedExternalText } from './gemini-roles';
import { PreflightInputSchema, type EstadoPipeline, type PreflightInput } from './schemas';

export interface CuratedOutletEntry {
  name: string;
  slug: string;
  country: string;
  url: string;
  host: string;
  active: boolean;
  verification_note: string;
}

export const CURATED_OUTLETS: readonly CuratedOutletEntry[] = (feeds as Array<{
  name: string;
  slug: string;
  country: string;
  url: string;
  active: boolean;
  verification_note: string;
}>).map((entry) => ({
  ...entry,
  host: new URL(entry.url).hostname.toLowerCase().replace(/^www\./, ''),
}));

export const LECTURA_AUTOMATICA_LEGAL_NOTICE =
  'LECTURA_AUTOMATICA está desactivada (false). Activarla requiere autorización expresa del dueño y revisión legal de robots.txt y términos del dominio.';

export const PIPELINE_USER_AGENT = 'ElIronicoAuditor/1.0 (+https://elironico.com/metodologia)';

export function isLecturaAutomaticaEnabled(
  env: Record<string, string | undefined> = process.env,
): boolean {
  return env.LECTURA_AUTOMATICA === 'true';
}

export function isJobsEnabled(
  env: Record<string, string | undefined> = process.env,
): boolean {
  return env.JOBS_ENABLED === 'true';
}

export function canonicalizePipelineUrl(raw: string): string {
  const sanitized = sanitizeSourceUrl(raw);
  const parsed = new URL(sanitized);
  parsed.hostname = parsed.hostname.toLowerCase();
  parsed.hash = '';
  for (const key of Array.from(parsed.searchParams.keys())) {
    const lower = key.toLowerCase();
    if (lower === 'amp' || lower === 'output' || lower.startsWith('utm_')) {
      parsed.searchParams.delete(key);
    }
  }
  parsed.pathname = parsed.pathname.replace(/\/amp\/?$/i, '') || '/';
  return parsed.toString();
}

export function hashCanonicalUrl(canonicalUrl: string): string {
  return createHash('sha256').update(canonicalUrl, 'utf8').digest('hex');
}

export function findCuratedOutlet(medioInput: string, urlHost: string): CuratedOutletEntry | null {
  const normHost = urlHost.toLowerCase().replace(/^www\./, '');
  const normMedio = normalizeOutletKey(medioInput);
  for (const entry of CURATED_OUTLETS) {
    const hostMatches = normHost === entry.host || normHost.endsWith(`.${entry.host}`);
    const nameMatches = normalizeOutletKey(entry.name) === normMedio || normalizeOutletKey(entry.slug) === normMedio;
    if (hostMatches && (!normMedio || nameMatches)) return entry;
  }
  // Segundo pase si el usuario escribió nombre curado distinto al subdominio exacto pero el dominio coincide.
  for (const entry of CURATED_OUTLETS) {
    if (normHost === entry.host || normHost.endsWith(`.${entry.host}`)) {
      return entry;
    }
  }
  return null;
}

/** Parser determinista simple para verificar reglas Disallow/Allow en robots.txt. */
export function isPathAllowedByRobotsTxt(
  robotsTxt: string,
  targetPath: string,
  userAgent = 'ElIronicoAuditor',
): boolean {
  const lines = robotsTxt.split(/\r?\n/);
  const normalizedPath = targetPath.startsWith('/') ? targetPath : `/${targetPath}`;
  const blocks: Array<{ agents: string[]; rules: Array<{ allow: boolean; path: string }> }> = [];
  let current: { agents: string[]; rules: Array<{ allow: boolean; path: string }> } | null = null;

  for (const rawLine of lines) {
    const line = rawLine.replace(/#.*$/, '').trim();
    if (!line) continue;
    const colon = line.indexOf(':');
    if (colon < 1) continue;
    const field = line.slice(0, colon).trim().toLowerCase();
    const value = line.slice(colon + 1).trim();
    if (field === 'user-agent') {
      if (!current || current.rules.length > 0) {
        current = { agents: [value.toLowerCase()], rules: [] };
        blocks.push(current);
      } else {
        current.agents.push(value.toLowerCase());
      }
    } else if (current && (field === 'disallow' || field === 'allow')) {
      current.rules.push({ allow: field === 'allow', path: value });
    }
  }

  const uaLower = userAgent.toLowerCase();
  const specific = blocks.filter((b) => b.agents.some((a) => a === uaLower || uaLower.includes(a) && a !== '*'));
  const wildcard = blocks.filter((b) => b.agents.includes('*'));
  const applicable = specific.length > 0 ? specific : wildcard;

  let matchedLen = -1;
  let allowed = true;
  for (const block of applicable) {
    for (const rule of block.rules) {
      if (!rule.path) continue;
      if (normalizedPath.startsWith(rule.path) && rule.path.length > matchedLen) {
        matchedLen = rule.path.length;
        allowed = rule.allow;
      }
    }
  }
  return allowed;
}

export interface PreflightCachedMatch {
  ejecucionId: string;
  estado: EstadoPipeline;
  updatedAt: string;
}

export interface PreflightResult {
  ok: boolean;
  errors: string[];
  warnings: string[];
  canonicalUrl: string;
  urlHash: string;
  curatedOutlet: CuratedOutletEntry | null;
  vistoPorSistema: string;
  publicadoSegunMedio: string;
  lecturaAutomatica: boolean;
  robotsPermitido: boolean;
  cachedExecution: PreflightCachedMatch | null;
  transientArticleSummaryForAnalista: string | null;
}

export interface PreflightDeps {
  recentOutlets: readonly PublishedOutletWindowRecord[];
  findCachedByUrlHash?: (urlHash: string) => Promise<PreflightCachedMatch | null>;
  fetcher?: typeof fetch;
  lookupHost?: Parameters<typeof assertSafePublicHttpsUrl>[1] extends infer T ? T extends { lookupHost?: infer L } ? L : never : never;
  skipDnsLookup?: boolean;
  env?: Record<string, string | undefined>;
  now?: () => Date;
}

export async function runEtapa0Preflight(
  rawInput: unknown,
  deps: PreflightDeps,
): Promise<{ input: PreflightInput | null; preflight: PreflightResult }> {
  const parsed = PreflightInputSchema.safeParse(rawInput);
  const now = (deps.now ?? (() => new Date()))();
  const vistoPorSistema = now.toISOString();
  const lecturaAutomatica = isLecturaAutomaticaEnabled(deps.env ?? process.env);

  if (!parsed.success) {
    return {
      input: null,
      preflight: {
        ok: false,
        errors: parsed.error.issues.map((i) => `${i.path.join('.')}: ${i.message}`),
        warnings: [LECTURA_AUTOMATICA_LEGAL_NOTICE],
        canonicalUrl: '',
        urlHash: '',
        curatedOutlet: null,
        vistoPorSistema,
        publicadoSegunMedio: '',
        lecturaAutomatica,
        robotsPermitido: true,
        cachedExecution: null,
        transientArticleSummaryForAnalista: null,
      },
    };
  }

  const input = parsed.data;
  const errors: string[] = [];
  const warnings: string[] = [];
  if (!lecturaAutomatica) warnings.push(LECTURA_AUTOMATICA_LEGAL_NOTICE);

  let canonicalUrl = '';
  let parsedUrl: URL | null = null;
  try {
    canonicalUrl = canonicalizePipelineUrl(input.url);
    parsedUrl = await assertSafePublicHttpsUrl(canonicalUrl, {
      lookupHost: deps.lookupHost,
      skipDnsLookup: deps.skipDnsLookup,
    });
  } catch (err) {
    errors.push(`URL inválida o insegura: ${err instanceof Error ? err.message : 'url_invalida'}`);
  }

  const urlHash = canonicalUrl ? hashCanonicalUrl(canonicalUrl) : '';
  const curatedOutlet = parsedUrl ? findCuratedOutlet(input.medio, parsedUrl.hostname) : null;
  if (!curatedOutlet) {
    errors.push(
      `El medio o dominio no pertenece a la lista curada (${CURATED_OUTLETS.map((o) => o.name).join(', ')}).`,
    );
  }

  // Control de duplicado / caché por URL canónica.
  let cachedExecution: PreflightCachedMatch | null = null;
  if (urlHash && deps.findCachedByUrlHash) {
    cachedExecution = await deps.findCachedByUrlHash(urlHash);
    if (cachedExecution) {
      warnings.push(
        `URL canónica ya analizada en ejecución ${cachedExecution.ejecucionId} (estado: ${cachedExecution.estado}). Se reutiliza caché sin repetir llamadas.`,
      );
    }
  }

  // Concentración > 40% en 30 días.
  if (curatedOutlet) {
    const conc = evaluatePublicationConcentration(deps.recentOutlets, [curatedOutlet.name], { now });
    if (!conc.allowed) {
      for (const b of conc.blockedOutlets) {
        errors.push(
          `Concentración mayor al 40%: ${b.medio} alcanzaría ${Math.round(b.projectedShare * 1000) / 10}% en los últimos 30 días (${b.currentCount + 1}/${conc.projectedTotal}). Publicación bloqueada hasta equilibrar.`,
        );
      }
    }
  }

  // Política de robots.txt y términos del dominio (+ lectura única en RAM si LECTURA_AUTOMATICA=true).
  let robotsPermitido = true;
  let transientArticleSummaryForAnalista: string | null = null;

  if (curatedOutlet && curatedOutlet.verification_note) {
    warnings.push(`Términos/catálogo de ${curatedOutlet.name}: ${curatedOutlet.verification_note}`);
  }

  if (lecturaAutomatica && errors.length === 0 && parsedUrl && !cachedExecution) {
    const fetcher = deps.fetcher ?? fetch;
    try {
      const robotsUrl = `${parsedUrl.origin}/robots.txt`;
      const robotsRes = await fetcher(robotsUrl, {
        method: 'GET',
        cache: 'no-store',
        signal: AbortSignal.timeout(4_000),
        headers: { 'User-Agent': PIPELINE_USER_AGENT },
      });
      if (robotsRes.ok) {
        const robotsText = await robotsRes.text();
        robotsPermitido = isPathAllowedByRobotsTxt(robotsText, parsedUrl.pathname);
        if (!robotsPermitido) {
          errors.push(`robots.txt de ${parsedUrl.hostname} prohíbe el acceso automático a ${parsedUrl.pathname}.`);
        }
      }
    } catch {
      warnings.push('No se pudo consultar robots.txt; procediendo con cautela bajo lectura manual/transitoria.');
    }

    if (robotsPermitido && errors.length === 0) {
      try {
        const pageRes = await fetcher(canonicalUrl, {
          method: 'GET',
          cache: 'no-store',
          redirect: 'manual',
          signal: AbortSignal.timeout(5_000),
          headers: { 'User-Agent': PIPELINE_USER_AGENT },
        });
        if (pageRes.ok) {
          const rawHtml = await pageRes.text();
          // Se procesa estrictamente en RAM como insumo transitorio y se descarta al devolver resultado (Regla 5).
          transientArticleSummaryForAnalista = sanitizeUntrustedExternalText(rawHtml, 6_000);
        } else {
          warnings.push(`Lectura transitoria devolvió HTTP ${pageRes.status}; el Analista operará solo con notas del editor.`);
        }
      } catch {
        warnings.push('No se pudo leer la URL de forma transitoria; el Analista operará solo con notas del editor.');
      }
    }
  }

  return {
    input,
    preflight: {
      ok: errors.length === 0,
      errors,
      warnings,
      canonicalUrl,
      urlHash,
      curatedOutlet,
      vistoPorSistema,
      publicadoSegunMedio: input.publicado_segun_medio,
      lecturaAutomatica,
      robotsPermitido,
      cachedExecution,
      transientArticleSummaryForAnalista,
    },
  };
}
