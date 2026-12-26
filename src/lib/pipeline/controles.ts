import { assertSafePublicHttpsUrl } from '../editorial-preanalysis';
import { isLowValueCritiqueText } from '../editorial-validator';
import { CURATED_OUTLETS } from './preflight';
import type {
  AnalistaAfirmacion,
  VerificadorCifra,
  VerificadorFuente,
  VerificadorHallazgo,
  VerificadorOutput,
  LibroEntrada,
} from './schemas';

const KNOWN_MEDIA_DOMAINS = new Set([
  ...CURATED_OUTLETS.map((o) => o.host),
  'reuters.com',
  'apnews.com',
  'afp.com',
  'efe.com',
  'telam.com.ar',
  'cnnespanol.cnn.com',
  'cnn.com',
  'nytimes.com',
  'washingtonpost.com',
  'elmundo.es',
  'eldiario.es',
  'lavanguardia.com',
  'latercera.com',
  'emol.com',
  'biobiochile.cl',
  'cooperativa.cl',
  'ciperchile.cl',
  'tn.com.ar',
  'c5n.com',
  'cronista.com',
]);

const KNOWN_MEDIA_NAME_RE =
  /\b(la\s+naci[oó]n|clar[ií]n|p[aá]gina\s*\/?\s*12|infobae|perfil|[aá]mbito|bbc|deutsche\s+welle|el\s+pa[ií]s|cinco\s+d[ií]as|reuters|associated\s+press|afp|efe|cnn|tn|c5n|cronista|ciper)\b/i;

const UNTRUSTED_HOST_RE = /(blogspot\.com|wordpress\.com|medium\.com|t\.co|bit\.ly|tinyurl\.com|facebook\.com|instagram\.com|x\.com|twitter\.com|tiktok\.com|youtube\.com)$/i;

export function normalizeMatchText(text: string): string {
  return text
    .toLowerCase()
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/[«»“”"'’`]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

function normalizeNumberVariants(rawValor: string): string[] {
  const compact = rawValor.trim().toLowerCase().replace(/\s+/g, '');
  if (!compact) return [];
  const digitsOnly = compact.replace(/[^\d.,]/g, '');
  const variants = new Set<string>([compact, digitsOnly]);
  if (digitsOnly) {
    variants.add(digitsOnly.replace(/\./g, ''));
    variants.add(digitsOnly.replace(/,/g, '.'));
    variants.add(digitsOnly.replace(/\./g, '').replace(',', '.'));
  }
  return Array.from(variants).filter(Boolean);
}

/** 4. Verifica que toda fuente clase fuente_primaria no pertenezca a un medio de comunicación. */
export function isMediaOutletSource(url: string, organismo: string): boolean {
  try {
    const host = new URL(url).hostname.toLowerCase().replace(/^www\./, '');
    for (const mediaHost of KNOWN_MEDIA_DOMAINS) {
      if (host === mediaHost || host.endsWith(`.${mediaHost}`)) return true;
    }
  } catch {
    return true;
  }
  return KNOWN_MEDIA_NAME_RE.test(organismo);
}

/** 1. Comprueba plausibilidad básica de dominio oficial/técnico respecto del organismo declarado. */
export function isPlausibleDomainForOrganism(url: string, organismo: string): boolean {
  let host = '';
  try {
    host = new URL(url).hostname.toLowerCase().replace(/^www\./, '');
  } catch {
    return false;
  }
  if (!host || UNTRUSTED_HOST_RE.test(host)) return false;

  // Dominios gubernamentales, académicos, multilaterales o .org tienen alta plausibilidad estructural.
  if (/\.(gob|gov|edu|int|mil)(\.[a-z]{2})?$/i.test(host) || /\.org(\.[a-z]{2})?$/i.test(host)) {
    return true;
  }

  // O si alguna palabra clave del organismo (>3 letras) figura en el host.
  const tokens = normalizeMatchText(organismo)
    .split(/\s+/)
    .filter((t) => t.length >= 4 && !['instituto', 'ministerio', 'nacional', 'direccion', 'publico', 'oficial'].includes(t));
  return tokens.some((tok) => host.includes(tok));
}

export interface FetchedSourceSnapshot {
  ok: boolean;
  status: number;
  text: string;
  publishedHeader: string | null;
}

export interface ValidatedLibroEntry extends LibroEntrada {
  validado_en_codigo: boolean;
  motivo_invalidacion: string | null;
}

export interface ValidatedHallazgoEntry extends VerificadorHallazgo {
  validado_en_codigo: boolean;
  motivo_invalidacion: string | null;
}

export interface ValidatedCifraEntry extends VerificadorCifra {
  validado_en_codigo: boolean;
  motivo_invalidacion: string | null;
}

export interface ValidatedFuenteEntry extends VerificadorFuente {
  http_status: number | null;
  dominio_plausible: boolean;
  visto_por_sistema: string;
  publicado_segun_medio: string;
  publicado_verificado: string | null;
}

export interface ControlesResult {
  libro: ValidatedLibroEntry[];
  cifras: ValidatedCifraEntry[];
  fuentes: ValidatedFuenteEntry[];
  hallazgos: ValidatedHallazgoEntry[];
  documentoClaveInaccesible: boolean;
  documentosInaccesibles: string[];
  etiquetaRecomendada: 'Informe verificado' | 'Informe';
  sinHallazgos: boolean;
  motivoSinHallazgos: string | null;
  erroresControl: string[];
}

export interface ControlesOptions {
  publicadoSegunMedio: string;
  vistoPorSistema?: string;
  urlPieza?: string;
  titularPieza?: string;
  verificarPiezaTextualmente?: boolean;
  afirmaciones?: readonly AnalistaAfirmacion[];
  fetcher?: typeof fetch;
  lookupHost?: Parameters<typeof assertSafePublicHttpsUrl>[1] extends infer T ? T extends { lookupHost?: infer L } ? L : never : never;
  skipDnsLookup?: boolean;
  timeoutMs?: number;
}

function stripTransientText(rawBody: string): string {
  return rawBody
    .replace(/<script[\s\S]*?<\/script>/gi, ' ')
    .replace(/<style[\s\S]*?<\/style>/gi, ' ')
    .replace(/<[^>]+>/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

function extractPublishedDateFromHtml(html: string, lastModifiedHeader: string | null): string | null {
  const metaMatch = /<meta[^>]+(?:article:published_time|datePublished|date)[^>]+content=["']([^"']{8,40})["']/i.exec(html);
  const raw = metaMatch?.[1] ?? lastModifiedHeader;
  if (!raw) return null;
  const ms = Date.parse(raw);
  return Number.isNaN(ms) ? null : new Date(ms).toISOString();
}

/** Lee en memoria (sin persistir) el texto limpio de una fuente HTTPS pública. */
export async function fetchSourceSnapshotTransient(
  url: string,
  options?: Pick<ControlesOptions, 'fetcher' | 'lookupHost' | 'skipDnsLookup' | 'timeoutMs'>,
): Promise<FetchedSourceSnapshot> {
  const fetcher = options?.fetcher ?? fetch;
  const timeoutMs = options?.timeoutMs ?? 6_000;
  try {
    await assertSafePublicHttpsUrl(url, {
      lookupHost: options?.lookupHost,
      skipDnsLookup: options?.skipDnsLookup,
    });
    const res = await fetcher(url, {
      method: 'GET',
      cache: 'no-store',
      signal: AbortSignal.timeout(timeoutMs),
      headers: { 'User-Agent': 'ElIronicoAuditor/1.0 (+https://elironico.com/metodologia)' },
    });
    const raw = res.ok ? await res.text() : '';
    return {
      ok: res.status === 200,
      status: res.status,
      text: raw ? stripTransientText(raw) : '',
      publishedHeader: res.ok ? extractPublishedDateFromHtml(raw, res.headers.get('last-modified')) : null,
    };
  } catch {
    return { ok: false, status: 0, text: '', publishedHeader: null };
  }
}

/**
 * Controles deterministas obligatorios entre Etapa 2 (Verificador) y Etapa 3 (Redactor):
 * 1. HTTP 200 + dominio plausible.
 * 2. Toda cita_corta de evidencia debe existir (normalizada) en la fuente transitoria.
 * 3. Todo valor de cifra debe existir en su fuente.
 * 4. Toda fuente_primaria no puede ser un medio de comunicación.
 * 5. Fechas separadas: visto_por_sistema, publicado_segun_medio, publicado_verificado.
 * 6. Lo que falla se invalida o baja a "inferido"; si no quedan hallazgos válidos media/alta ni consistente interesante -> sin_hallazgos.
 */
export async function ejecutarControlesPostVerificacion(
  verificacion: VerificadorOutput,
  options: ControlesOptions,
): Promise<ControlesResult> {
  const vistoPorSistema = options.vistoPorSistema ?? new Date().toISOString();
  const erroresControl: string[] = [];

  // Cache transitorio en RAM durante esta función (nunca se persiste el cuerpo).
  const sourceCache = new Map<string, FetchedSourceSnapshot>();

  const uniqueUrls = Array.from(
    new Set([
      ...verificacion.fuentes.map((f) => f.url),
      ...verificacion.libro.map((l) => l.evidencia.fuente_url),
      ...verificacion.cifras.map((c) => c.fuente_url),
      ...verificacion.hallazgos
        .map((h) => h.taxonomia_emisor_verificada?.fuente_url)
        .filter((u): u is string => typeof u === 'string' && u.length > 0),
      ...(options.verificarPiezaTextualmente && options.urlPieza ? [options.urlPieza] : []),
    ]),
  );

  for (const url of uniqueUrls) {
    sourceCache.set(url, await fetchSourceSnapshotTransient(url, options));
  }

  // Regla adicional: comprobar textualmente titular y citas de la pieza auditada contra la versión vista.
  const pieceSnap =
    options.verificarPiezaTextualmente && options.urlPieza
      ? sourceCache.get(options.urlPieza)
      : undefined;
  const pieceTextNorm =
    pieceSnap?.ok && pieceSnap.text.length >= 150 ? normalizeMatchText(pieceSnap.text) : '';
  if (pieceTextNorm && options.titularPieza) {
    const titNorm = normalizeMatchText(options.titularPieza);
    if (titNorm && !pieceTextNorm.includes(titNorm)) {
      erroresControl.push(
        `Titular de la pieza auditada no coincide textualmente con la versión vista en ${options.urlPieza}: corregir o retirar.`,
      );
    }
  }

  // Control 1, 4, 5 y anacronismo (Regla 4.1) sobre fuentes.
  const anachronisticUrls = new Set<string>();
  const fuentes: ValidatedFuenteEntry[] = verificacion.fuentes.map((f) => {
    const snap = sourceCache.get(f.url);
    const isMediaSource =
      (f.clase === 'fuente_primaria' || f.clase === 'fuente_declarativa')
      && isMediaOutletSource(f.url, f.organismo);
    const plausible =
      !isMediaSource
      && (f.clase !== 'fuente_primaria' || isPlausibleDomainForOrganism(f.url, f.organismo));
    if (isMediaSource) {
      erroresControl.push(`Fuente rechazada por ser medio de comunicación: ${f.organismo} (${f.url}).`);
    } else if (!snap?.ok) {
      erroresControl.push(`La fuente ${f.url} no respondió HTTP 200 (status ${snap?.status ?? 0}).`);
    } else if (!plausible) {
      erroresControl.push(`Dominio no plausible para el organismo "${f.organismo}": ${f.url}.`);
    }
    if (
      f.clase === 'fuente_primaria'
      && /^\d{4}-\d{2}-\d{2}$/.test(options.publicadoSegunMedio)
      && f.fecha_documento > options.publicadoSegunMedio
    ) {
      anachronisticUrls.add(f.url);
      erroresControl.push(
        `Anacronismo (Regla 4.1): el documento primario ${f.url} (${f.fecha_documento}) es posterior a la nota (${options.publicadoSegunMedio}).`,
      );
    }
    return {
      ...f,
      clase: isMediaSource ? 'cobertura_analizada' : f.clase,
      http_status: snap?.status ?? null,
      dominio_plausible: plausible,
      visto_por_sistema: vistoPorSistema,
      publicado_segun_medio: options.publicadoSegunMedio,
      publicado_verificado: snap?.publishedHeader ?? null,
    };
  });

  const validPrimaryUrls = new Set(
    fuentes
      .filter((f) => f.clase === 'fuente_primaria' && f.http_status === 200 && f.dominio_plausible)
      .map((f) => f.url),
  );

  // Control 2 y 6 sobre el libro de evidencias.
  const libro: ValidatedLibroEntry[] = verificacion.libro.map((entry) => {
    const snap = sourceCache.get(entry.evidencia.fuente_url);
    const fuenteDeclarada = fuentes.find((f) => f.url === entry.evidencia.fuente_url);
    const organismo = fuenteDeclarada?.organismo ?? '';

    if (!snap?.ok) {
      return {
        ...entry,
        estado: 'inferido',
        validado_en_codigo: false,
        motivo_invalidacion: `Fuente inaccesible (HTTP ${snap?.status ?? 0}).`,
      };
    }
    if (isMediaOutletSource(entry.evidencia.fuente_url, organismo)) {
      return {
        ...entry,
        estado: 'inferido',
        validado_en_codigo: false,
        motivo_invalidacion: 'La fuente indicada es un medio de comunicación, no una fuente primaria.',
      };
    }
    if (fuenteDeclarada && !fuenteDeclarada.dominio_plausible) {
      return {
        ...entry,
        estado: 'inferido',
        validado_en_codigo: false,
        motivo_invalidacion: 'El dominio no resulta plausible para el organismo declarado.',
      };
    }
    if (entry.evidencia.cita_corta) {
      const hay = normalizeMatchText(snap.text);
      const needle = normalizeMatchText(entry.evidencia.cita_corta);
      if (!hay || !needle || !hay.includes(needle)) {
        erroresControl.push(`Cita inventada o ausente en fuente ${entry.evidencia.fuente_url}: "${entry.evidencia.cita_corta}".`);
        return {
          ...entry,
          estado: 'inferido',
          validado_en_codigo: false,
          motivo_invalidacion: 'La cita_corta no aparece en el texto transitorio de la fuente.',
        };
      }
    }
    if (entry.estado === 'no_verificado' || entry.estado === 'inferido') {
      return {
        ...entry,
        validado_en_codigo: false,
        motivo_invalidacion: 'Sin respaldo documental concluyente.',
      };
    }
    return {
      ...entry,
      validado_en_codigo: true,
      motivo_invalidacion: null,
    };
  });

  // Control 3 sobre cifras.
  const cifras: ValidatedCifraEntry[] = verificacion.cifras.map((cifra) => {
    const snap = sourceCache.get(cifra.fuente_url);
    if (!snap?.ok) {
      return {
        ...cifra,
        validado_en_codigo: false,
        motivo_invalidacion: `Fuente de cifra sin HTTP 200 (status ${snap?.status ?? 0}).`,
      };
    }
    const hay = normalizeMatchText(snap.text);
    const variants = normalizeNumberVariants(cifra.valor);
    const found = variants.some((v) => hay.includes(v));
    if (!found) {
      erroresControl.push(`Cifra no hallada en fuente ${cifra.fuente_url}: ${cifra.valor}.`);
      return {
        ...cifra,
        validado_en_codigo: false,
        motivo_invalidacion: 'El valor numérico no aparece en el texto transitorio de la fuente.',
      };
    }
    return {
      ...cifra,
      validado_en_codigo: true,
      motivo_invalidacion: null,
    };
  });

  const validLibroIds = new Set(libro.filter((l) => l.validado_en_codigo).map((l) => `${l.afirmacion_id}::${l.evidencia.fuente_url}`));
  const afById = new Map((options.afirmaciones ?? []).map((a) => [a.id, a]));
  const NOMENCLATURE_CLAIM_RE =
    /\b(llama(?:ba)?\s+comunicaci[oó]n|en\s+lugar\s+de\s+comunicad|nomenclatura\s+(?:oficial|incorrecta|err[oó]nea)|rotula\s+(?:mal|incorrectamente)\s+(?:el|la)\s+(?:aviso|comunicad|norma|serie))/i;
  const PLACEHOLDER_PIECE_QUOTE_RE = /^(cita registrada en evidencia primaria|afirmaci[oó]n verificada en documento|sin cita)$/i;

  // Control 6 sobre hallazgos (incluye Regla 4.1, 4.11 y reglas nuevas de cita literal, tercero y taxonomía).
  const hallazgos: ValidatedHallazgoEntry[] = verificacion.hallazgos.map((h) => {
    const snap = sourceCache.get(h.fuente_url);
    const isMedia = isMediaOutletSource(h.fuente_url, '');
    const linkedAf = afById.get(h.afirmacion_id);
    const pieceQuote = (h.cita_pieza ?? linkedAf?.cita_corta ?? '').trim();

    if (h.tipo !== 'consistente' && isLowValueCritiqueText(h.dato_correcto)) {
      return {
        ...h,
        validado_en_codigo: false,
        motivo_invalidacion:
          'Crítica de bajo valor (Regla 4.11): "no enlaza" o "no incluye el anexo" no justifica un informe.',
      };
    }
    if (
      h.tipo === 'error_factual'
      && (!pieceQuote || pieceQuote.split(/\s+/u).filter(Boolean).length > 15 || PLACEHOLDER_PIECE_QUOTE_RE.test(pieceQuote))
    ) {
      return {
        ...h,
        validado_en_codigo: false,
        motivo_invalidacion:
          'Regla nueva: toda acusación de error exige transcribir la frase exacta de la pieza (<=15 palabras).',
      };
    }
    if (pieceTextNorm && pieceQuote) {
      const qNorm = normalizeMatchText(pieceQuote);
      if (qNorm && !pieceTextNorm.includes(qNorm)) {
        erroresControl.push(
          `Cita de la pieza no coincide textualmente con la versión vista (${options.urlPieza}): "${pieceQuote}".`,
        );
        return {
          ...h,
          validado_en_codigo: false,
          motivo_invalidacion:
            'Regla de cotejo textual: la cita de la pieza no coincide textualmente con la versión vista; corregir o retirar.',
        };
      }
    }
    if (h.es_cita_de_tercero === true && h.medio_la_hace_suya !== true && h.tipo === 'error_factual') {
      return {
        ...h,
        validado_en_codigo: false,
        motivo_invalidacion:
          'Regla nueva: no se imputa al medio un error de una cita de un tercero salvo que el medio la haga suya.',
      };
    }
    if (h.es_reparo_nomenclatura === true || NOMENCLATURE_CLAIM_RE.test(h.dato_correcto)) {
      const taxUrl = h.taxonomia_emisor_verificada?.fuente_url;
      const taxSnap = taxUrl ? sourceCache.get(taxUrl) : undefined;
      const taxValid = Boolean(
        taxUrl
        && !isMediaOutletSource(taxUrl, h.taxonomia_emisor_verificada?.emisor ?? '')
        && isPlausibleDomainForOrganism(taxUrl, h.taxonomia_emisor_verificada?.emisor ?? '')
        && taxSnap?.ok,
      );
      if (!taxValid) {
        return {
          ...h,
          validado_en_codigo: false,
          motivo_invalidacion:
            'Regla nueva: todo reparo de forma o nomenclatura exige comprobar previamente la taxonomía oficial del emisor (HTTP 200).',
        };
      }
    }
    if (h.tipo === 'omision_relevante' && anachronisticUrls.has(h.fuente_url)) {
      return {
        ...h,
        validado_en_codigo: false,
        motivo_invalidacion:
          'Anacronismo (Regla 4.1): el documento oficial fue publicado después de la nota analizada.',
      };
    }
    if (!snap?.ok || isMedia || !validPrimaryUrls.has(h.fuente_url)) {
      return {
        ...h,
        validado_en_codigo: false,
        motivo_invalidacion: isMedia
          ? 'El hallazgo apunta a un medio y no a una fuente primaria.'
          : 'La fuente del hallazgo no superó el control HTTP 200 / dominio.',
      };
    }
    const matchesLibro = validLibroIds.has(`${h.afirmacion_id}::${h.fuente_url}`)
      || libro.some((l) => l.afirmacion_id === h.afirmacion_id && l.validado_en_codigo);
    if (!matchesLibro) {
      return {
        ...h,
        validado_en_codigo: false,
        motivo_invalidacion: 'El hallazgo carece de respaldo válido en el libro de evidencias tras controles.',
      };
    }
    return {
      ...h,
      validado_en_codigo: true,
      motivo_invalidacion: null,
    };
  });

  const validos = hallazgos.filter((h) => h.validado_en_codigo);
  // Regla estricta: si el análisis solo confirma cifras (consistente) sin ninguna discrepancia relevante,
  // no es un informe: se archiva como sin_hallazgos.
  const tieneDiscrepanciaRelevante = validos.some(
    (h) => h.tipo !== 'consistente' && (h.gravedad === 'alta' || h.gravedad === 'media'),
  );

  const docsInaccesibles = Array.from(new Set(verificacion.documentos_inaccesibles ?? []));
  for (const f of fuentes) {
    if (f.clase === 'fuente_primaria' && f.http_status !== 200) {
      docsInaccesibles.push(`${f.organismo} (${f.url})`);
    }
  }
  const documentoClaveInaccesible =
    Boolean(verificacion.documento_clave_inaccesible) || docsInaccesibles.length > 0;
  const etiquetaRecomendada: 'Informe verificado' | 'Informe' = documentoClaveInaccesible
    ? 'Informe'
    : 'Informe verificado';

  const sinHallazgos = !tieneDiscrepanciaRelevante;
  const motivoSinHallazgos = sinHallazgos
    ? 'El análisis solo confirma cifras sin discrepancia relevante (error factual, omisión relevante o encuadre discutible de gravedad media/alta): se archiva como sin_hallazgos.'
    : null;

  return {
    libro,
    cifras,
    fuentes,
    hallazgos,
    documentoClaveInaccesible,
    documentosInaccesibles: docsInaccesibles,
    etiquetaRecomendada,
    sinHallazgos,
    motivoSinHallazgos,
    erroresControl,
  };
}
