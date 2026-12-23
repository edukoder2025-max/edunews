import { lookup as dnsLookup } from 'node:dns/promises';
import { z } from 'zod';
import {
  GENERO_DEFINICIONES,
  PreAnalisisResultadoSchema,
  PreAnalisisSolicitudSchema,
  sanitizeSourceUrl,
  sugerirGeneroPorTitular,
  type CifraNota,
  type CitaNota,
  type GeneroPeriodistico,
  type PreAnalisisPuntoCritica,
  type PreAnalisisResultado,
} from './editorial-schemas';
import { contarPalabras } from './editorial-validator';
import { assertGeminiRolesConfigured, callGemini, getGeminiKeySlotCount, warmGeminiModelCache, type GeminiTextGenerator } from './gemini';

export class PreanalysisKeySlotRetryError extends Error {
  readonly status: number;
  readonly failedKeySlot: number;
  readonly nextKeySlot: number;
  readonly totalKeySlots: number;
  readonly detail: string;

  constructor(params: { status: number; failedKeySlot: number; nextKeySlot: number; totalKeySlots: number; detail: string }) {
    super(params.detail);
    this.status = params.status;
    this.failedKeySlot = params.failedKeySlot;
    this.nextKeySlot = params.nextKeySlot;
    this.totalKeySlots = params.totalKeySlots;
    this.detail = params.detail;
  }
}

const MAX_PREANALYZE_BODY_BYTES = 64_000;
const MAX_HTML_BYTES = 750_000;
const FETCH_TIMEOUT_MS = 4_500;
const MIN_COMPLETE_WORDS = 150;
const MAX_EPHEMERAL_CHARS_FOR_GEMINI = 9_000;

export interface PreanalysisEnv {
  VERCEL_ENV?: string;
  EDITORIAL_GENERATION_ENABLED?: string;
}

export interface PreanalysisDependencies {
  fetcher?: typeof fetch;
  generator?: GeminiTextGenerator;
  sleeper?: (ms: number) => Promise<void>;
  recordAttempt?: (model?: string) => Promise<void> | void;
  lookupHost?: typeof dnsLookup;
}

interface EphemeralArticleSignals {
  estadoLectura: 'completa' | 'incompleta' | 'bloqueada';
  palabrasUtiles: number;
  titularExtraido: string | null;
  autorExtraido: string | null;
  fechaExtraida: string | null;
  seccionExtraida: string | null;
  jsonLdTipos: string[];
  /** Ephemeral excerpt kept strictly in RAM for the current classification call; never stored or returned. */
  textoEphemero: string;
  aviso: string | null;
}

function json(status: number, body: unknown): Response {
  return Response.json(body, {
    status,
    headers: { 'Cache-Control': 'no-store, max-age=0', 'X-Content-Type-Options': 'nosniff' },
  });
}

function decodeHtmlEntities(input: string): string {
  return input
    .replace(/&#(\d+);/g, (_m, code) => String.fromCodePoint(Number(code) || 32))
    .replace(/&#x([0-9a-f]+);/gi, (_m, hex) => String.fromCodePoint(Number.parseInt(hex, 16) || 32))
    .replace(/&nbsp;/gi, ' ')
    .replace(/&amp;/gi, '&')
    .replace(/&quot;/gi, '"')
    .replace(/&#0*39;|&apos;/gi, "'")
    .replace(/&lt;/gi, '<')
    .replace(/&gt;/gi, '>')
    .replace(/&laquo;/gi, '«')
    .replace(/&raquo;/gi, '»')
    .replace(/&ldquo;|&rdquo;/gi, '"')
    .replace(/&lsquo;|&rsquo;/gi, "'");
}

function stripTags(html: string): string {
  return decodeHtmlEntities(html.replace(/<[^>]+>/g, ' ')).replace(/\s+/g, ' ').trim();
}

function isDisallowedIpAddress(ip: string): boolean {
  const lower = ip.toLowerCase();
  if (lower.includes(':')) {
    const clean = lower.split('%')[0] ?? lower;
    if (clean === '::' || clean === '::1' || clean.startsWith('fe80:') || clean.startsWith('fc') || clean.startsWith('fd')) {
      return true;
    }
    const mapped = clean.startsWith('::ffff:') ? clean.slice('::ffff:'.length) : null;
    if (mapped) return isDisallowedIpAddress(mapped);
    return false;
  }
  const parts = lower.split('.').map((p) => Number(p));
  if (parts.length !== 4 || parts.some((n) => !Number.isInteger(n) || n < 0 || n > 255)) return false;
  const [a, b] = parts as [number, number, number, number];
  if (a === 0 || a === 10 || a === 127) return true;
  if (a === 169 && b === 254) return true;
  if (a === 172 && b >= 16 && b <= 31) return true;
  if (a === 192 && b === 168) return true;
  if (a === 100 && b >= 64 && b <= 127) return true;
  if (a >= 224) return true;
  return false;
}

/** Ensures a target URL points to a public HTTPS destination and rejects localhost / private networks. */
export async function assertSafePublicHttpsUrl(
  rawUrl: string,
  options?: { lookupHost?: typeof dnsLookup; skipDnsLookup?: boolean },
): Promise<URL> {
  const parsed = new URL(rawUrl);
  if (parsed.protocol !== 'https:' || parsed.username || parsed.password) {
    throw new Error('unsafe_source_url');
  }
  if (parsed.port && parsed.port !== '443') {
    throw new Error('unsafe_source_port');
  }
  const host = parsed.hostname.toLowerCase().replace(/^\[|\]$/g, '');
  if (!host || host === 'localhost' || /\.(localhost|local|internal|arpa|lan)$/i.test(host)) {
    throw new Error('unsafe_source_host');
  }
  if (/^\d+\.\d+\.\d+\.\d+$/.test(host) || host.includes(':')) {
    if (isDisallowedIpAddress(host)) throw new Error('unsafe_private_ip');
    return parsed;
  }
  if (!options?.skipDnsLookup) {
    const lookupFn = options?.lookupHost ?? dnsLookup;
    try {
      const records = await lookupFn(host, { all: true });
      if (records.some((r) => isDisallowedIpAddress(r.address))) {
        throw new Error('unsafe_resolved_ip');
      }
    } catch (error) {
      if (error instanceof Error && error.message.startsWith('unsafe_')) throw error;
    }
  }
  return parsed;
}

function readMetaContent(html: string, names: readonly string[]): string | null {
  for (const name of names) {
    const escaped = name.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
    const patterns = [
      new RegExp(`<meta[^>]+(?:name|property)=["']${escaped}["'][^>]*content=["']([^"']{2,300})["'][^>]*>`, 'i'),
      new RegExp(`<meta[^>]+content=["']([^"']{2,300})["'][^>]*(?:name|property)=["']${escaped}["'][^>]*>`, 'i'),
    ];
    for (const re of patterns) {
      const match = re.exec(html);
      if (match?.[1]) return decodeHtmlEntities(match[1]).replace(/\s+/g, ' ').trim();
    }
  }
  return null;
}

function extractJsonLdMetadata(html: string): {
  tipos: string[];
  headline: string | null;
  author: string | null;
  datePublished: string | null;
  section: string | null;
} {
  const tipos: string[] = [];
  let headline: string | null = null;
  let author: string | null = null;
  let datePublished: string | null = null;
  let section: string | null = null;

  const scriptRe = /<script[^>]+type=["']application\/ld\+json["'][^>]*>([\s\S]*?)<\/script>/gi;
  let match: RegExpExecArray | null;
  while ((match = scriptRe.exec(html)) !== null) {
    const raw = match[1]?.trim();
    if (!raw) continue;
    try {
      const parsed = JSON.parse(raw) as unknown;
      const items = Array.isArray(parsed)
        ? parsed
        : parsed && typeof parsed === 'object' && Array.isArray((parsed as { '@graph'?: unknown[] })['@graph'])
          ? (parsed as { '@graph': unknown[] })['@graph']
          : [parsed];
      for (const node of items) {
        if (!node || typeof node !== 'object') continue;
        const obj = node as Record<string, unknown>;
        const rawType = obj['@type'];
        if (typeof rawType === 'string') tipos.push(rawType);
        else if (Array.isArray(rawType)) {
          for (const entry of rawType) if (typeof entry === 'string') tipos.push(entry);
        }
        if (!headline && typeof obj.headline === 'string') headline = obj.headline.trim();
        if (!datePublished && typeof obj.datePublished === 'string') {
          const d = obj.datePublished.trim().slice(0, 10);
          if (/^\d{4}-\d{2}-\d{2}$/.test(d)) datePublished = d;
        }
        if (!section && typeof obj.articleSection === 'string') section = obj.articleSection.trim();
        if (!author && obj.author) {
          if (typeof obj.author === 'string') author = obj.author.trim();
          else if (Array.isArray(obj.author)) {
            const first = obj.author.find((a) => a && typeof a === 'object' && typeof (a as { name?: unknown }).name === 'string') as
              | { name: string }
              | undefined;
            if (first?.name) author = first.name.trim();
          } else if (typeof obj.author === 'object' && typeof (obj.author as { name?: unknown }).name === 'string') {
            author = ((obj.author as { name: string }).name).trim();
          }
        }
      }
    } catch {
      // Ignore malformed JSON-LD blocks on third-party pages.
    }
  }
  return { tipos: Array.from(new Set(tipos)).slice(0, 8), headline, author, datePublished, section };
}

function detectPaywallOrBotGate(htmlLower: string, visibleLower: string): boolean {
  const markers = [
    'just a moment...',
    'attention required! | cloudflare',
    'verify you are human',
    'enable javascript and cookies to continue',
    'suscríbete para seguir leyendo',
    'suscribite para seguir leyendo',
    'contenido exclusivo para suscriptores',
    'ya eres suscriptor? inicia sesión',
    'inicia sesión para seguir leyendo',
    'subscribe to continue reading',
    'px-captcha',
    'g-recaptcha',
  ];
  return markers.some((m) => htmlLower.includes(m) || visibleLower.includes(m));
}

/** Extracts transient structure/reading signals from an HTML document without persisting it anywhere. */
export function extractEphemeralArticleSignals(html: string, fallbackTitle: string): EphemeralArticleSignals {
  const ld = extractJsonLdMetadata(html);
  const ogTitle = readMetaContent(html, ['og:title', 'twitter:title']);
  const metaAuthor = readMetaContent(html, ['author', 'article:author', 'parsely-author']);
  const metaDate = readMetaContent(html, ['article:published_time', 'og:updated_time', 'date']);
  const metaSection = readMetaContent(html, ['article:section', 'parsely-section']);
  const h1Match = /<h1[^>]*>([\s\S]*?)<\/h1>/i.exec(html);
  const titleMatch = /<title[^>]*>([\s\S]*?)<\/title>/i.exec(html);

  const titularExtraido = (
    ld.headline
    || (h1Match?.[1] ? stripTags(h1Match[1]) : null)
    || ogTitle
    || (titleMatch?.[1] ? stripTags(titleMatch[1]) : null)
    || fallbackTitle
  ).slice(0, 300);

  const dateCandidate = ld.datePublished ?? (metaDate ? metaDate.slice(0, 10) : null);
  const fechaExtraida = dateCandidate && /^\d{4}-\d{2}-\d{2}$/.test(dateCandidate) ? dateCandidate : null;

  const cleanedHtml = html
    .replace(/<!--[\s\S]*?-->/g, ' ')
    .replace(/<(script|style|noscript|svg|nav|header|footer|aside|form)\b[\s\S]*?<\/\1>/gi, ' ');

  const containerMatch = /<article\b[^>]*>([\s\S]*?)<\/article>/i.exec(cleanedHtml)
    ?? /<main\b[^>]*>([\s\S]*?)<\/main>/i.exec(cleanedHtml);
  const scopeHtml = containerMatch?.[1] ?? cleanedHtml;

  const paragraphs: string[] = [];
  const pRe = /<(?:p|blockquote|h2|h3)\b[^>]*>([\s\S]*?)<\/(?:p|blockquote|h2|h3)>/gi;
  let pMatch: RegExpExecArray | null;
  while ((pMatch = pRe.exec(scopeHtml)) !== null) {
    const cleanP = stripTags(pMatch[1] ?? '');
    if (contarPalabras(cleanP) >= 5) paragraphs.push(cleanP);
  }

  let textoEphemero = paragraphs.join('\n').trim();
  if (contarPalabras(textoEphemero) < 40 && containerMatch?.[1]) {
    const fallbackP: string[] = [];
    const globalRe = /<p\b[^>]*>([\s\S]*?)<\/p>/gi;
    while ((pMatch = globalRe.exec(cleanedHtml)) !== null) {
      const cleanP = stripTags(pMatch[1] ?? '');
      if (contarPalabras(cleanP) >= 6) fallbackP.push(cleanP);
    }
    if (contarPalabras(fallbackP.join(' ')) > contarPalabras(textoEphemero)) {
      textoEphemero = fallbackP.join('\n').trim();
    }
  }

  const palabrasUtiles = contarPalabras(textoEphemero);
  const blocked = detectPaywallOrBotGate(html.toLowerCase(), textoEphemero.toLowerCase());

  if (blocked) {
    return {
      estadoLectura: 'bloqueada',
      palabrasUtiles,
      titularExtraido,
      autorExtraido: ld.author ?? metaAuthor,
      fechaExtraida,
      seccionExtraida: ld.section ?? metaSection,
      jsonLdTipos: ld.tipos,
      textoEphemero: '',
      aviso: 'Se detectó muro de pago, captcha o bloqueo anti-bot. Abrí la nota en el navegador para validar Regla 0 manualmente.',
    };
  }
  if (palabrasUtiles < MIN_COMPLETE_WORDS) {
    return {
      estadoLectura: 'incompleta',
      palabrasUtiles,
      titularExtraido,
      autorExtraido: ld.author ?? metaAuthor,
      fechaExtraida,
      seccionExtraida: ld.section ?? metaSection,
      jsonLdTipos: ld.tipos,
      textoEphemero: textoEphemero.slice(0, MAX_EPHEMERAL_CHARS_FOR_GEMINI),
      aviso: `Solo se leyeron ${palabrasUtiles} palabras útiles (mínimo ~${MIN_COMPLETE_WORDS}). Confirmá manualmente el cuerpo completo en el enlace.`,
    };
  }

  return {
    estadoLectura: 'completa',
    palabrasUtiles,
    titularExtraido,
    autorExtraido: ld.author ?? metaAuthor,
    fechaExtraida,
    seccionExtraida: ld.section ?? metaSection,
    jsonLdTipos: ld.tipos,
    textoEphemero: textoEphemero.slice(0, MAX_EPHEMERAL_CHARS_FOR_GEMINI),
    aviso: null,
  };
}

async function readBoundedTextResponse(response: Response): Promise<string> {
  const declared = Number(response.headers.get('content-length') || 0);
  if (declared > MAX_HTML_BYTES) throw new Error('html_too_large');
  if (!response.body) return '';
  const reader = response.body.getReader();
  const chunks: Uint8Array[] = [];
  let total = 0;
  try {
    while (true) {
      const { done, value } = await reader.read();
      if (done) break;
      total += value.byteLength;
      if (total > MAX_HTML_BYTES) {
        chunks.push(value.subarray(0, value.byteLength - (total - MAX_HTML_BYTES)));
        await reader.cancel();
        break;
      }
      chunks.push(value);
    }
  } finally {
    reader.releaseLock();
  }
  return new TextDecoder('utf-8', { fatal: false }).decode(Buffer.concat(chunks));
}

async function fetchEphemeralArticleSignals(
  cleanUrl: string,
  fallbackTitle: string,
  deps: PreanalysisDependencies,
): Promise<EphemeralArticleSignals> {
  const fetcher = deps.fetcher ?? fetch;
  const skipDnsLookup = Boolean(deps.fetcher) && !deps.lookupHost;
  const deadlineSignal = AbortSignal.timeout(FETCH_TIMEOUT_MS);
  let currentUrl = cleanUrl;

  try {
    for (let hop = 0; hop <= 3; hop += 1) {
      await assertSafePublicHttpsUrl(currentUrl, { lookupHost: deps.lookupHost, skipDnsLookup });
      const response = await fetcher(currentUrl, {
        method: 'GET',
        cache: 'no-store',
        redirect: 'manual',
        signal: deadlineSignal,
        headers: {
          Accept: 'text/html,application/xhtml+xml;q=0.9,*/*;q=0.8',
          'Accept-Language': 'es-AR,es;q=0.9',
          'User-Agent': 'ElIronicoEditorialAuditor/1.0',
        },
      });

      if (response.status >= 300 && response.status < 400) {
        const location = response.headers.get('location');
        if (!location || hop === 3) {
          return {
            estadoLectura: 'bloqueada',
            palabrasUtiles: 0,
            titularExtraido: fallbackTitle,
            autorExtraido: null,
            fechaExtraida: null,
            seccionExtraida: null,
            jsonLdTipos: [],
            textoEphemero: '',
            aviso: 'El medio devolvió demasiadas redirecciones al intentar leer la nota.',
          };
        }
        currentUrl = new URL(location, currentUrl).toString();
        continue;
      }

      if (response.status === 401 || response.status === 403 || response.status === 429 || response.status === 451) {
        return {
          estadoLectura: 'bloqueada',
          palabrasUtiles: 0,
          titularExtraido: fallbackTitle,
          autorExtraido: null,
          fechaExtraida: null,
          seccionExtraida: null,
          jsonLdTipos: [],
          textoEphemero: '',
          aviso: `El medio respondió HTTP ${response.status} al servidor. Abrí el enlace en tu navegador para leerla manualmente.`,
        };
      }

      if (!response.ok) {
        return {
          estadoLectura: 'incompleta',
          palabrasUtiles: 0,
          titularExtraido: fallbackTitle,
          autorExtraido: null,
          fechaExtraida: null,
          seccionExtraida: null,
          jsonLdTipos: [],
          textoEphemero: '',
          aviso: `No se pudo leer la nota automáticamente (HTTP ${response.status}). Confirmá el contenido manualmente.`,
        };
      }

      const contentType = response.headers.get('content-type') ?? '';
      if (contentType && !/html|xml|xhtml/i.test(contentType)) {
        return {
          estadoLectura: 'incompleta',
          palabrasUtiles: 0,
          titularExtraido: fallbackTitle,
          autorExtraido: null,
          fechaExtraida: null,
          seccionExtraida: null,
          jsonLdTipos: [],
          textoEphemero: '',
          aviso: 'La URL no devolvió HTML legible directamente. Revisala de forma manual antes de auditar.',
        };
      }

      const html = await readBoundedTextResponse(response);
      return extractEphemeralArticleSignals(html, fallbackTitle);
    }
  } catch (error) {
    const code = error instanceof Error && error.message.startsWith('unsafe_')
      ? 'URL rechazada por política de seguridad de red.'
      : 'No se pudo conectar con la URL dentro del tiempo límite.';
    return {
      estadoLectura: 'bloqueada',
      palabrasUtiles: 0,
      titularExtraido: fallbackTitle,
      autorExtraido: null,
      fechaExtraida: null,
      seccionExtraida: null,
      jsonLdTipos: [],
      textoEphemero: '',
      aviso: `${code} Si la nota es válida, leela en tu navegador y cargá tus observaciones manualmente.`,
    };
  }

  return {
    estadoLectura: 'incompleta',
    palabrasUtiles: 0,
    titularExtraido: fallbackTitle,
    autorExtraido: null,
    fechaExtraida: null,
    seccionExtraida: null,
    jsonLdTipos: [],
    textoEphemero: '',
    aviso: 'Lectura automática incompleta.',
  };
}

function inferGenreWithSignals(title: string, url: string, signals: EphemeralArticleSignals): GeneroPeriodistico {
  const secLower = (signals.seccionExtraida ?? '').toLowerCase();
  const ldJoined = signals.jsonLdTipos.join(' ').toLowerCase();
  if (/opinion|columna|editorial/.test(secLower) || ldJoined.includes('opinion')) return 'opinion';
  if (/entrevista/.test(secLower) || ldJoined.includes('interview')) return 'entrevista';
  if (/reportage/.test(ldJoined) || /investigaci[oó]n|especiales/.test(secLower)) return 'reportaje';
  if (/brand studio|patrocinado|comercial/.test(secLower)) return 'gacetilla';
  return sugerirGeneroPorTitular(signals.titularExtraido ?? title, url);
}

function buildHeuristicPreanalysis(
  input: { url: string; title: string; publisher: string; fecha: string },
  signals: EphemeralArticleSignals,
): PreAnalisisResultado {
  const titularExacto = (signals.titularExtraido || input.title).slice(0, 300);
  const genero = inferGenreWithSignals(titularExacto, input.url, signals);
  const def = GENERO_DEFINICIONES[genero];

  const puntos: PreAnalisisPuntoCritica[] = def.queAuditar.slice(0, 4).map((regla, idx) => ({
    dimension: idx === 0 ? `Foco principal (${def.label})` : `Criterio #${idx + 1}`,
    punto: regla,
    por_que_importa: `En piezas clasificadas como ${def.label}, este eje define la calidad periodística sin exigir: ${def.queNoExigir[0] ?? 'criterios ajenos'}.`,
  }));

  return {
    estado_lectura: signals.estadoLectura,
    analisis_modo: 'heuristico',
    palabras_utiles: signals.palabrasUtiles,
    publicable: signals.estadoLectura === 'completa',
    genero,
    genero_indeterminado: false,
    confianza: signals.seccionExtraida || signals.jsonLdTipos.length > 0 ? 0.72 : 0.55,
    evidencia_clasificacion: signals.seccionExtraida
      ? `Sección/metadatos detectados (${signals.seccionExtraida}) y señales del titular para ${def.label}.`
      : `Clasificación orientativa por estructura del titular y ruta URL (${def.label}); verificá al leer la pieza.`,
    titular_exacto: titularExacto,
    autor_pieza: signals.autorExtraido ?? 'Redacción / Sin firma detectada',
    fecha_pieza: signals.fechaExtraida ?? input.fecha,
    actores_clave: [input.publisher].filter((v) => v.trim().length >= 2),
    puntos_critica: puntos,
    observaciones_sugeridas: [],
    que_falta_sugerido: '',
    citas_sugeridas: [],
    cifras_sugeridas: [],
    formato_sugerido: 'nota_breve',
    fuente_primaria_recomendada:
      genero === 'entrevista'
        ? 'Documento oficial, resolución de organismo competente o estudio que respalde o desmienta las cifras/imputaciones del entrevistado.'
        : 'Documento oficial, boletín estadístico o fuente primaria externa citada o aludida en la cobertura.',
    aviso_lectura: signals.aviso,
  };
}

const GeminiPreAnalysisRawSchema = z.object({
  estado_lectura: z.enum(['completa', 'incompleta', 'bloqueada']).optional(),
  genero: z.enum(['noticia_dura', 'reportaje', 'entrevista', 'opinion', 'gacetilla', 'indeterminado']),
  confianza: z.number().min(0).max(1),
  evidencia_clasificacion: z.string().trim().min(5).max(360),
  titular_exacto: z.string().trim().min(3).max(300).optional(),
  autor_pieza: z.string().trim().max(120).optional(),
  fecha_pieza: z.string().trim().optional(),
  actores_clave: z.array(z.string().trim().min(2).max(120)).max(12).default([]),
  puntos_critica: z
    .array(
      z.object({
        dimension: z.string().trim().min(2).max(90),
        punto: z.string().trim().min(8).max(260),
        por_que_importa: z.string().trim().min(8).max(260),
      }),
    )
    .min(1)
    .max(6),
  observaciones_sugeridas: z.array(z.string().trim().min(15).max(340)).max(5).default([]),
  que_falta_sugerido: z.string().trim().max(600).default(''),
  citas_sugeridas: z.array(z.string().trim().min(3)).max(4).default([]),
  cifras_sugeridas: z
    .array(
      z.object({
        valor: z.string().trim().min(1).max(40),
        unidad: z.string().trim().min(1).max(80),
        periodo: z.string().trim().min(1).max(80),
        base_comparativa: z.string().trim().max(180).nullable().optional(),
      }),
    )
    .max(6)
    .default([]),
  fuente_primaria_recomendada: z.string().trim().max(260).default(''),
});

function normalizeText(value: string): string {
  return value.toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/\s+/g, ' ').trim();
}

export function buildPreAnalysisPrompt(input: {
  url: string;
  title: string;
  publisher: string;
  fecha: string;
  signals: EphemeralArticleSignals;
}): string {
  const lecturaTexto =
    input.signals.estadoLectura === 'completa'
      ? `LECTURA VERIFICADA EN SERVIDOR: completa (~${input.signals.palabrasUtiles} palabras útiles).`
      : `LECTURA EN SERVIDOR LIMITADA: estado="${input.signals.estadoLectura}" (${input.signals.palabrasUtiles} palabras útiles). NO inventes hechos no visibles.`;

  return `Eres el editor y analista principal de El Irónico. Realizas el PRE-ANÁLISIS previo a redactar la crítica (Regla 0 + Paso 1).

Tu objetivo ahora NO es redactar el informe final ni reproducir el texto ajeno: es clasificar con precisión el GÉNERO PERIODÍSTICO del artículo y extraer los PUNTOS IMPORTANTES que debe considerar la crítica editorial según ese género.

REGLA 0 — LECTURA:
- ${lecturaTexto}
- Si el texto extraído es escaso o bloqueado, NO inventes citas, cifras ni detalles ocultos.

PASO 1 — GÉNERO PERIODÍSTICO (elige UNO solo, nunca evalúes un texto con reglas de otro género):
1. "noticia_dura": hecho reciente verificable, pirámide invertida, Redacción/cronista. Auditar titular vs cuerpo, atribución, contraparte en acusaciones graves nuevas, cifras/fechas. NO exigir análisis histórico profundo.
2. "reportaje": investigación extensa, múltiples voces, documentos citados, datos propios. Auditar rigor documental/metodológico, derecho a réplica, trazabilidad a documentos, límites explícitos. NO exigir brevedad artificial.
3. "entrevista": titular tipo "Nombre (y cargo): Cita", diálogo P&R o declaraciones de una sola persona entrevistada. Auditar calidad de preguntas y repreguntas ante contradicciones o acusaciones graves, encuadre del titular, contexto/interés del entrevistado y verificación de datos que afirma. JAMÁS exigir "otra voz" ni "falta de contraparte" dentro de la entrevista.
4. "opinion": columna firmada, editorial, tesis explícita en primera persona o adjetivos valorativos. Auditar transparencia de opinión, veracidad de datos base, falacias y conflictos de interés. JAMÁS exigir neutralidad ni balance de voces.
5. "gacetilla": lenguaje corporativo/promocional, ausencia de preguntas incómodas, Brand Studio / patrocinado / comunicado sin contraste. Auditar disfraz informativo y afirmaciones promocionales sin chequeo.
6. "indeterminado": solo si no es clasificable o el texto está completamente ilegible.

REGLAS DE SEGURIDAD Y ORIGINALIDAD:
- Nombra actores con nombre propio (personas, empresas, organismos públicos, lugares). Prohibido "una activista", "ciertas autoridades", "las empresas mencionadas".
- "observaciones_sugeridas": escribe de 3 a 5 apuntes ANALÍTICOS breves (entre 25 y 260 caracteres c/u) redactados con palabras propias sobre técnicas periodísticas, omisiones, repreguntas faltantes o encuadres a revisar. NUNCA copies párrafos del artículo.
- "citas_sugeridas": como máximo 3 frases literales muy breves (<= 15 palabras cada una, SIN comillas externas) SOLO si aparecen textualmente en el texto leído; si no hubo lectura completa, devuelve [].
- "cifras_sugeridas": incluye únicamente cifras numéricas reales cuyo programa/organismo exacto y vínculo con el tema central queden explícitos en el texto leído (explica ese nombre exacto y su relación en "base_comparativa"). Si aparece una cifra o programa secundario (ej. "veinte mil inscriptos") sin nombre exacto ni relación clara con la nota, OMÍTELA por completo.

DATOS DE LA PIEZA SELECCIONADA:
- Medio (cobertura_analizada): ${input.publisher}
- URL: ${input.url}
- Titular inicial: ${input.signals.titularExtraido ?? input.title}
- Autor detectado: ${input.signals.autorExtraido ?? 'No detectado'}
- Fecha detectada: ${input.signals.fechaExtraida ?? input.fecha}
- Sección / tipos estructurados: ${input.signals.seccionExtraida ?? 'Sin sección'} | ${input.signals.jsonLdTipos.join(', ') || 'Sin JSON-LD'}

${input.signals.textoEphemero ? `TEXTO EFÍMERO EXTRAÍDO PARA DIAGNÓSTICO (no copiar ni reproducir):\n${input.signals.textoEphemero}` : 'SIN CUERPO COMPLETO DISPONIBLE: diagnostica usando solo titular, URL y metadatos sin inventar.'}

Responde únicamente con JSON válido:
{"estado_lectura":"completa|incompleta|bloqueada","genero":"noticia_dura|reportaje|entrevista|opinion|gacetilla|indeterminado","confianza":0.9,"evidencia_clasificacion":"...","titular_exacto":"...","autor_pieza":"...","fecha_pieza":"YYYY-MM-DD","actores_clave":["..."],"puntos_critica":[{"dimension":"...","punto":"...","por_que_importa":"..."}],"observaciones_sugeridas":["..."],"que_falta_sugerido":"...","citas_sugeridas":["..."],"cifras_sugeridas":[{"valor":"...","unidad":"...","periodo":"...","base_comparativa":"..."}],"fuente_primaria_recomendada":"..."}`;
}

function sanitizeAiResult(
  rawParsed: z.infer<typeof GeminiPreAnalysisRawSchema>,
  input: { url: string; title: string; publisher: string; fecha: string },
  signals: EphemeralArticleSignals,
): PreAnalisisResultado {
  const titularExacto = (rawParsed.titular_exacto || signals.titularExtraido || input.title).slice(0, 300);
  const generoIndeterminado = rawParsed.genero === 'indeterminado';
  const generoFinal: GeneroPeriodistico = rawParsed.genero === 'indeterminado'
    ? inferGenreWithSignals(titularExacto, input.url, signals)
    : rawParsed.genero;

  // Never let AI mark reading complete if our HTTP/HTML check detected blocked or < 150 words.
  const estadoLectura: 'completa' | 'incompleta' | 'bloqueada' =
    signals.estadoLectura === 'completa'
      ? (rawParsed.estado_lectura ?? 'completa')
      : signals.estadoLectura;

  const isReadable = estadoLectura === 'completa';
  const fechaPieza = rawParsed.fecha_pieza && /^\d{4}-\d{2}-\d{2}$/.test(rawParsed.fecha_pieza)
    ? rawParsed.fecha_pieza
    : (signals.fechaExtraida ?? input.fecha);

  const corpusPermitido = normalizeText(
    [titularExacto, input.title, signals.textoEphemero].filter(Boolean).join(' '),
  );

  const citasSeguras: CitaNota[] = isReadable
    ? rawParsed.citas_sugeridas
        .map((c) => c.replace(/^["«“]+|["»”]+$/g, '').trim())
        .filter((c) => c.length >= 3 && contarPalabras(c) >= 1 && contarPalabras(c) <= 15)
        .filter((c) => corpusPermitido.includes(normalizeText(c)))
        .slice(0, 3)
        .map((texto) => ({ texto, url: input.url }))
    : [];

  const cifrasSeguras: CifraNota[] = rawParsed.cifras_sugeridas
    .filter((cf) => {
      const digits = cf.valor.replace(/[^\d]/g, '');
      return digits.length > 0 && corpusPermitido.includes(normalizeText(cf.valor));
    })
    .slice(0, 6)
    .map((cf) => ({
      valor: cf.valor,
      unidad: cf.unidad,
      periodo: cf.periodo,
      base_comparativa: cf.base_comparativa?.trim() ? cf.base_comparativa.trim() : null,
      url: input.url,
    }));

  return PreAnalisisResultadoSchema.parse({
    estado_lectura: estadoLectura,
    analisis_modo: isReadable ? 'ia_y_lectura' : 'ia_solo_metadatos',
    palabras_utiles: signals.palabrasUtiles,
    publicable: isReadable && !generoIndeterminado,
    genero: generoFinal,
    genero_indeterminado: generoIndeterminado,
    confianza: rawParsed.confianza,
    evidencia_clasificacion: rawParsed.evidencia_clasificacion,
    titular_exacto: titularExacto,
    autor_pieza: (rawParsed.autor_pieza || signals.autorExtraido || 'Redacción / Sin firma detectada').slice(0, 120),
    fecha_pieza: fechaPieza,
    actores_clave: rawParsed.actores_clave.slice(0, 12),
    puntos_critica: rawParsed.puntos_critica.slice(0, 5),
    observaciones_sugeridas: rawParsed.observaciones_sugeridas.slice(0, 5),
    que_falta_sugerido: rawParsed.que_falta_sugerido.slice(0, 600),
    citas_sugeridas: citasSeguras,
    cifras_sugeridas: cifrasSeguras,
    formato_sugerido: 'nota_breve',
    fuente_primaria_recomendada: rawParsed.fuente_primaria_recomendada.slice(0, 260),
    aviso_lectura: signals.aviso ?? (generoIndeterminado
      ? 'El género automático quedó dudoso; confirmá manualmente la categoría en Paso 1.'
      : null),
  });
}

/** Analyzes a selected coverage article ephemerally (Regla 0 + Paso 1 + genre critique blueprint). */
export async function runEditorialPreanalysis(
  rawInput: unknown,
  env: PreanalysisEnv,
  deps: PreanalysisDependencies = {},
): Promise<PreAnalisisResultado> {
  const parsedInput = PreAnalisisSolicitudSchema.safeParse(rawInput);
  if (!parsedInput.success) {
    throw new Error('invalid_preanalysis_input');
  }

  const cleanUrl = sanitizeSourceUrl(parsedInput.data.url);
  await assertSafePublicHttpsUrl(cleanUrl, {
    lookupHost: deps.lookupHost,
    skipDnsLookup: Boolean(deps.fetcher) && !deps.lookupHost,
  });

  const fechaFallback = parsedInput.data.fecha_documento ?? new Date().toISOString().slice(0, 10);
  const metaInput = {
    url: cleanUrl,
    title: parsedInput.data.title,
    publisher: parsedInput.data.publisher,
    fecha: fechaFallback,
  };

  const allowedEnv = env.VERCEL_ENV === 'preview' || env.VERCEL_ENV === 'production';
  const aiEnabled = allowedEnv && env.EDITORIAL_GENERATION_ENABLED === 'true';
  const requestedKeySlot = parsedInput.data.keySlot;
  const totalKeySlots = deps.generator ? 1 : getGeminiKeySlotCount('GENERADORA');
  if (requestedKeySlot !== undefined && totalKeySlots > 0 && requestedKeySlot >= totalKeySlots) {
    throw new Error('invalid_key_slot');
  }

  if (!aiEnabled && !deps.generator) {
    const fallbackSignals: EphemeralArticleSignals = {
      estadoLectura: 'incompleta',
      palabrasUtiles: 0,
      titularExtraido: metaInput.title,
      autorExtraido: null,
      fechaExtraida: metaInput.fecha,
      seccionExtraida: null,
      jsonLdTipos: [],
      textoEphemero: '',
      aviso: 'Pre-análisis heurístico por titular y URL (la IA de generación no está activa en este entorno). Leé la pieza antes de marcar Regla 0.',
    };
    return buildHeuristicPreanalysis(metaInput, fallbackSignals);
  }

  const [signals] = await Promise.all([
    fetchEphemeralArticleSignals(cleanUrl, metaInput.title, deps),
    deps.generator || deps.fetcher ? Promise.resolve([]) : warmGeminiModelCache('GENERADORA'),
  ]);

  const isStepped = requestedKeySlot !== undefined;
  const hasNextKey = isStepped && requestedKeySlot + 1 < totalKeySlots;

  try {
    const generator: GeminiTextGenerator = deps.generator ?? (() => {
      assertGeminiRolesConfigured(['GENERADORA']);
      return (prompt, role) => callGemini(prompt, role, deps.fetcher, deps.sleeper, {
        maxAttempts: hasNextKey ? 1 : 2,
        baseDelayMs: 600,
        timeoutMs: isStepped ? 14_000 : 12_000,
        model: isStepped ? 'gemini-2.5-flash' : undefined,
        keySlot: requestedKeySlot,
        retryMalformedResponse: false,
        onBeforeAttempt: (_attemptRole, model) => {
          void Promise.resolve(deps.recordAttempt?.(model)).catch(() => undefined);
        },
      });
    })();

    const prompt = buildPreAnalysisPrompt({ ...metaInput, signals });
    const raw = await generator(prompt, 'GENERADORA');
    const decoded = JSON.parse(raw) as unknown;
    const validRaw = GeminiPreAnalysisRawSchema.parse(decoded);
    return sanitizeAiResult(validRaw, metaInput, signals);
  } catch (error) {
    if (isStepped && hasNextKey) {
      const msg = error instanceof Error ? error.message : '';
      const httpMatch = /Gemini returned HTTP (\d{3})/.exec(msg);
      const upstreamStatus = httpMatch ? Number(httpMatch[1]) : 503;
      const isTimeout = error instanceof Error && (error.name === 'TimeoutError' || error.name === 'AbortError' || /timeout|aborted/i.test(msg));
      const status = isTimeout ? 504 : upstreamStatus === 429 ? 429 : 503;
      const detail = isTimeout
        ? 'Tiempo agotado (14 s) con gemini-2.5-flash.'
        : httpMatch
          ? `Gemini devolvió HTTP ${upstreamStatus} con gemini-2.5-flash.`
          : 'Respuesta inválida o fallo temporal con gemini-2.5-flash.';
      throw new PreanalysisKeySlotRetryError({
        status,
        failedKeySlot: requestedKeySlot,
        nextKeySlot: requestedKeySlot + 1,
        totalKeySlots,
        detail,
      });
    }
    return buildHeuristicPreanalysis(metaInput, signals);
  }
}

/** HTTP handler for POST /api/admin/editorial/preanalyze. Never stores or exposes external article bodies. */
export async function handleEditorialPreanalysisRequest(
  request: Request,
  adminEmail: string | null,
  env: PreanalysisEnv,
  deps: PreanalysisDependencies = {},
): Promise<Response> {
  if (!adminEmail) return json(401, { error: 'admin_authentication_required' });
  if (request.method !== 'POST') return json(405, { error: 'method_not_allowed' });
  if (!/^application\/json(?:\s*;|$)/i.test(request.headers.get('content-type') ?? '')) {
    return json(415, { error: 'json_content_type_required' });
  }

  let body: unknown;
  try {
    if (Number(request.headers.get('content-length') ?? 0) > MAX_PREANALYZE_BODY_BYTES) {
      return json(413, { error: 'request_too_large' });
    }
    const text = await request.text();
    if (Buffer.byteLength(text, 'utf8') > MAX_PREANALYZE_BODY_BYTES) {
      return json(413, { error: 'request_too_large' });
    }
    body = JSON.parse(text);
  } catch {
    return json(400, { error: 'invalid_json' });
  }

  const parsedSlot = body && typeof body === 'object' && !Array.isArray(body) && typeof (body as { keySlot?: unknown }).keySlot === 'number'
    ? (body as { keySlot: number }).keySlot
    : undefined;
  const totalKeySlots = deps.generator ? 1 : getGeminiKeySlotCount('GENERADORA');

  try {
    const result = await runEditorialPreanalysis(body, env, deps);
    return json(200, {
      ok: true,
      preanalysis: result,
      ...(totalKeySlots > 0 ? { keySlotUsed: parsedSlot ?? 0, totalKeySlots } : {}),
    });
  } catch (error) {
    if (error instanceof PreanalysisKeySlotRetryError) {
      return json(error.status, {
        ok: false,
        error: 'preanalysis_key_failed',
        detail: error.detail,
        failedKeySlot: error.failedKeySlot,
        nextKeySlot: error.nextKeySlot,
        totalKeySlots: error.totalKeySlots,
        retryNextKey: true,
        modelTried: 'gemini-2.5-flash',
      });
    }
    const message = error instanceof Error ? error.message : 'preanalysis_failed';
    if (message === 'invalid_preanalysis_input' || message === 'invalid_key_slot' || message.startsWith('unsafe_')) {
      return json(400, { error: message });
    }
    return json(502, { error: 'preanalysis_unavailable' });
  }
}
