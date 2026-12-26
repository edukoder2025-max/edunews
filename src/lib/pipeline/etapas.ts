import { z } from 'zod';
import { REGLAS, validarBorrador, type Formato } from '../editorial-validator';
import {
  fetchSourceSnapshotTransient,
  isMediaOutletSource,
  type ControlesResult,
  type ValidatedHallazgoEntry,
  type ValidatedLibroEntry,
} from './controles';
import { canonicalizePipelineUrl } from './preflight';
import {
  callPipelineRoleGemini,
  PipelineProviderFormatError,
  PipelineProviderResponseError,
  wrapExternalDataForModel,
  type PipelineQuotaLedger,
  type PipelineQuotaWarning,
  type RoleCallOptions,
  type RoleCallResult,
} from './gemini-roles';
import {
  AnalistaOutputSchema,
  AuditorOutputSchema,
  RedactorDraftSchema,
  RedactorResponseSchema,
  VerificadorOutputSchema,
  type AnalistaOutput,
  type AuditorOutput,
  type PipelineGenero,
  type PipelineRol,
  type PreflightInput as PipelinePreflightInput,
  type RedactorDraft,
  type VerificadorOutput,
} from './schemas';

export const PROMPT_VERSIONS: Record<PipelineRol, string> = {
  ANALISTA: 'analista-v1.1',
  VERIFICADOR: 'verificador-v1.1',
  REDACTOR: 'redactor-v1.1',
  AUDITOR: 'auditor-v1.1',
};

export const ANALISTA_SYSTEM_PROMPT =
  'Eres analista de medios de El Irónico. Lees una pieza periodística y extraes, sin juzgar todavía, las afirmaciones concretas que podrían verificarse con documentos o datos primarios. No evalúas calidad ni intenciones. No copies párrafos: parafrasea en menos de 30 palabras y transcribe la cita literal exacta (<=15 palabras) distinguiendo si proviene del medio o de un tercero citado. Clasifica el género con honestidad: una nota de espectáculos no es noticia dura. Si no hay afirmaciones verificables, recomienda descartar. Responde solo JSON válido.';

export const VERIFICADOR_SYSTEM_PROMPT =
  'Eres verificador adversarial. Tu trabajo es intentar REFUTAR la crítica antes de que exista. Incluye siempre la pieza auditada como cobertura_analizada (URL, medio, fecha, titular exacto) y comprueba textualmente titular y citas contra la versión vista (si no coinciden, corrige o retira). Antes de clasificar algo como "inferido", consulta la fuente oficial específica: si el organismo ya lo documentó (p. ej. el PIB para una recesión técnica), es un hecho ("documentado"). Para juzgar "lideraron las bajas" usa incidencias (p.p.), no variaciones porcentuales, declarando la unidad. Si el análisis solo confirma cifras sin discrepancia relevante, marca veredicto="sin_hallazgos". Busca evidencia en fuentes primarias completas (comunicados van como fuente_declarativa). Si un anexo clave no abrió, marca documento_clave_inaccesible=true. Toda acusación de error exige cita_pieza exacta (<=15 palabras). No imputes errores de terceros al medio ni reparos de nomenclatura sin taxonomía del emisor. Responde solo JSON válido.';

export const REDACTOR_SYSTEM_PROMPT =
  "Eres redactor de El Irónico. Escribes en español rioplatense neutro SOLO con el libro validado (informe 600-900 pal., nota_breve 300-400 pal.). Nunca llames 'inferencia' a un hecho ya documentado por el organismo oficial específico. Para juzgar 'lideraron las bajas' usa incidencias (p.p.) y declara la unidad, nunca variaciones porcentuales simples. Prohibido atribuir causas (estacionales, metodológicas, etc.) sin cita expresa de la fuente. Toda acusación de error cita textualmente la frase exacta de la pieza (<=15 palabras) comprobada contra la versión vista. No uses 'falla', 'yerra', 'descuido' ni 'error' en titulares salvo 10 pruebas superadas y criterio explícito del medio. Titular, bajada/resumen y cuerpo no pueden contradecirse. No atribuyas intenciones ni uses relleno evaluativo. Ironía solo en el cierre. Si el libro no alcanza, responde {\"error\":\"notas_insuficientes\"}. Solo JSON válido.";

export const AUDITOR_SYSTEM_PROMPT =
  'Eres auditor editorial adversarial de El Irónico. Ejecutas Pasada A (fidelidad: pieza auditada enlazada en fuentes con URL/medio/fecha/titular exacto y cotejo textual; hechos documentados por organismos nunca rotulados como "inferencia"; incidencias p.p. para "lideraron las bajas"; cero atribuciones causales sin cita; cero informes que solo confirmen cifras sin discrepancia relevante; cero errores de terceros imputados al medio; cero reparos de nomenclatura sin taxonomía del emisor; cero contradicciones internas; titular sin "falla"/"yerra"/"descuido"/"error" sin 10 pruebas y criterio explícito) y Pasada B (refutación en defensa de la nota original). Responde solo JSON válido con veredicto, puntajes (0-10), problemas, objeciones_fuertes, instrucciones_correccion y resumen_para_dueno (máx. 40 palabras).';

export type RoleInvoker = (rol: PipelineRol, options: RoleCallOptions) => Promise<RoleCallResult>;

export interface StageContextDeps {
  ejecucionId: string;
  env?: Record<string, string | undefined>;
  fetcher?: typeof fetch;
  skipDnsLookup?: boolean;
  sleeper?: (ms: number) => Promise<void>;
  ledger?: PipelineQuotaLedger;
  onQuotaWarning?: (warning: PipelineQuotaWarning) => void;
  invokeRole?: RoleInvoker;
}

const MAX_ZOD_RETRIES = 2;

async function callWithZodRetry<Schema extends z.ZodTypeAny>(
  rol: PipelineRol,
  baseOptions: Omit<RoleCallOptions, 'env' | 'fetcher' | 'sleeper' | 'ledger' | 'onQuotaWarning' | 'ejecucionId'>,
  schema: Schema,
  deps: StageContextDeps,
): Promise<{ data: z.output<Schema>; modelo: string; promptVersion: string; tokensTotal: number }> {
  const invoker: RoleInvoker = deps.invokeRole ?? callPipelineRoleGemini;
  let userPrompt = baseOptions.userPrompt;
  let tokensTotal = 0;

  for (let attempt = 0; attempt <= MAX_ZOD_RETRIES; attempt += 1) {
    let callResult: RoleCallResult;
    try {
      callResult = await invoker(rol, {
        ...baseOptions,
        userPrompt,
        ejecucionId: deps.ejecucionId,
        env: deps.env,
        fetcher: deps.fetcher,
        sleeper: deps.sleeper,
        ledger: deps.ledger,
        onQuotaWarning: deps.onQuotaWarning,
      });
    } catch (err) {
      if (err instanceof PipelineProviderFormatError && attempt < MAX_ZOD_RETRIES) {
        userPrompt = `${baseOptions.userPrompt}\n\nERROR ANTERIOR DE FORMATO: ${err.message}. Responde ÚNICAMENTE con un objeto JSON válido acorde al esquema.`;
        continue;
      }
      throw err;
    }

    tokensTotal += callResult.tokensEntrada + callResult.tokensSalida;

    let decoded: unknown;
    try {
      decoded = JSON.parse(callResult.rawText);
    } catch {
      if (attempt === MAX_ZOD_RETRIES) {
        throw new PipelineProviderResponseError(`${rol}: JSON inválido tras ${MAX_ZOD_RETRIES + 1} intentos`);
      }
      userPrompt = `${baseOptions.userPrompt}\n\nERROR ANTERIOR: La respuesta no fue JSON válido. Responde solo JSON.`;
      continue;
    }

    const parsed = schema.safeParse(decoded);
    if (parsed.success) {
      return {
        data: parsed.data,
        modelo: callResult.modelo,
        promptVersion: callResult.promptVersion,
        tokensTotal,
      };
    }

    if (attempt === MAX_ZOD_RETRIES) {
      const msg = parsed.error.issues.map((i) => `${i.path.join('.')}: ${i.message}`).join(' | ');
      throw new PipelineProviderResponseError(`${rol}: esquema inválido tras reintentos (${msg})`);
    }
    const issueList = parsed.error.issues.map((i) => `- ${i.path.join('.') || 'raíz'}: ${i.message}`).join('\n');
    userPrompt = `${baseOptions.userPrompt}\n\nCORRIGE ESTOS ERRORES DE ESQUEMA ZOD EN TU JSON:\n${issueList}`;
  }

  throw new PipelineProviderResponseError(`${rol}: falló validación Zod`);
}

/** Determina si una pieza de entretenimiento/celebridades u opinión puede continuar según Etapa 1. */
export function passesAnalistaGenreGate(analista: AnalistaOutput): boolean {
  if (analista.genero === 'entretenimiento_celebridades' || analista.genero === 'opinion') {
    const tieneHechoOCifra = analista.afirmaciones.some((a) => a.tipo === 'hecho' || a.tipo === 'cifra');
    const tieneFuenteCandidata = analista.fuentes_primarias_candidatas.length > 0;
    return tieneHechoOCifra && tieneFuenteCandidata;
  }
  return true;
}

export async function runEtapa1Analista(
  params: {
    input: PipelinePreflightInput;
    canonicalUrl: string;
    publicadoSegunMedio: string;
    transientText: string | null;
  },
  deps: StageContextDeps,
): Promise<{
  analista: AnalistaOutput;
  modelo: string;
  promptVersion: string;
  tokensTotal: number;
  gateStatus: 'continuar' | 'descartado_por_genero' | 'sin_base';
  gateReason: string | null;
}> {
  const parts = [
    `Medio curado: ${params.input.medio}`,
    `URL canónica: ${params.canonicalUrl}`,
    `Fecha de publicación declarada por el editor (publicado_segun_medio): ${params.publicadoSegunMedio}`,
    params.input.titular_orientativo
      ? wrapExternalDataForModel('Titular orientativo cargado por editor', params.input.titular_orientativo, 300)
      : '',
    (params.input.enfoque_profesional?.length ?? 0) > 0
      ? `Enfoque profesional priorizado por el editor: ${params.input.enfoque_profesional.join('; ')}`
      : '',
    params.input.observaciones.length > 0
      ? `Observaciones del editor:\n${params.input.observaciones.map((o, i) => `${i + 1}. ${o}`).join('\n')}`
      : 'Observaciones del editor: (ninguna)',
    params.input.citas_cortas.length > 0
      ? `Citas cortas cargadas (<=15 pal.): ${JSON.stringify(params.input.citas_cortas)}`
      : 'Citas cortas cargadas: []',
    params.input.fuentes_editor.length > 0
      ? `Fuentes preliminares cargadas por el editor: ${JSON.stringify(params.input.fuentes_editor)}`
      : '',
    params.transientText
      ? wrapExternalDataForModel('Texto transitorio en memoria de la pieza', params.transientText, 5500)
      : 'Modo sin lectura automática (LECTURA_AUTOMATICA=false): trabaja exclusivamente con los datos y observaciones cargados arriba.',
    `Esquema JSON estricto requerido:\n{"genero":"noticia_dura|analisis|opinion|entretenimiento_celebridades|otro","titular_pieza":"...","afirmaciones":[{"id":"A1","texto":"<=30 palabras","tipo":"hecho|cifra|atribucion|inferencia","cita_corta":"<=15 palabras o null","verificable_con":"..."}],"encuadre":{"voces":[],"lenguaje_cargado":[],"omisiones_sospechadas":[]},"fuentes_primarias_candidatas":[{"descripcion":"","organismo":"","url":"https://... o null"}],"recomendacion":"continuar|descartar_por_genero|descartar_sin_verificable"}`,
  ].filter(Boolean);

  const res = await callWithZodRetry(
    'ANALISTA',
    {
      systemPrompt: ANALISTA_SYSTEM_PROMPT,
      userPrompt: parts.join('\n\n'),
      promptVersion: PROMPT_VERSIONS.ANALISTA,
      maxAttempts: 2,
      temperature: 0.1,
    },
    AnalistaOutputSchema,
    deps,
  );

  if (res.data.recomendacion === 'descartar_por_genero' || !passesAnalistaGenreGate(res.data)) {
    return {
      analista: res.data,
      modelo: res.modelo,
      promptVersion: res.promptVersion,
      tokensTotal: res.tokensTotal,
      gateStatus: 'descartado_por_genero',
      gateReason: `Pieza clasificada como "${res.data.genero}" sin afirmaciones tipo hecho/cifra con fuente primaria candidata.`,
    };
  }
  if (res.data.recomendacion === 'descartar_sin_verificable' || res.data.afirmaciones.length === 0) {
    return {
      analista: res.data,
      modelo: res.modelo,
      promptVersion: res.promptVersion,
      tokensTotal: res.tokensTotal,
      gateStatus: 'sin_base',
      gateReason: 'El Analista determinó que no existen afirmaciones verificables contrastables con fuentes primarias.',
    };
  }

  return {
    analista: res.data,
    modelo: res.modelo,
    promptVersion: res.promptVersion,
    tokensTotal: res.tokensTotal,
    gateStatus: 'continuar',
    gateReason: null,
  };
}

export async function runEtapa2Verificador(
  params: {
    analista: AnalistaOutput;
    input: PipelinePreflightInput;
    canonicalUrl: string;
  },
  deps: StageContextDeps,
): Promise<{
  verificacion: VerificadorOutput;
  modelo: string;
  promptVersion: string;
  tokensTotal: number;
  sinBase: boolean;
}> {
  // Lectura transitoria en memoria de fuentes primarias cargadas/candidatas (se descarta al finalizar).
  const candidateUrls = Array.from(
    new Set(
      [
        ...params.input.fuentes_editor.filter((f) => f.clase === 'fuente_primaria').map((f) => f.url),
        ...params.analista.fuentes_primarias_candidatas
          .map((f) => f.url)
          .filter((u): u is string => typeof u === 'string' && u.length > 0),
      ]
        .map((raw) => {
          try {
            return canonicalizePipelineUrl(raw);
          } catch {
            return '';
          }
        })
        .filter((u) => u.startsWith('https://') && !isMediaOutletSource(u, '')),
    ),
  ).slice(0, 3);

  const transientSourceBlocks: string[] = [];
  for (const sourceUrl of candidateUrls) {
    const snap = await fetchSourceSnapshotTransient(sourceUrl, {
      fetcher: deps.fetcher,
      skipDnsLookup: deps.skipDnsLookup,
      timeoutMs: 5_000,
    });
    if (snap.ok && snap.text) {
      transientSourceBlocks.push(
        wrapExternalDataForModel(`Contenido transitorio en memoria de fuente primaria (${sourceUrl})`, snap.text, 4_200),
      );
    } else {
      transientSourceBlocks.push(
        `Fuente consultada (${sourceUrl}): HTTP ${snap.status} (sin contenido utilizable).`,
      );
    }
  }

  const userPrompt = [
    `Género clasificado: ${params.analista.genero}`,
    wrapExternalDataForModel('Titular de la pieza analizada', params.analista.titular_pieza, 350),
    `Afirmaciones a contrastar:\n${JSON.stringify(params.analista.afirmaciones)}`,
    `Fuentes primarias candidatas del Analista:\n${JSON.stringify(params.analista.fuentes_primarias_candidatas)}`,
    `Fuentes cargadas por el editor:\n${JSON.stringify(params.input.fuentes_editor)}`,
    `Observaciones del editor:\n${JSON.stringify(params.input.observaciones)}`,
    transientSourceBlocks.length > 0
      ? `DOCUMENTOS PRIMARIOS LEÍDOS TRANSITORIAMENTE EN MEMORIA:\n${transientSourceBlocks.join('\n\n')}`
      : 'No se pudo obtener texto transitorio de ninguna URL de fuente primaria externa.',
    `URL de la cobertura analizada (solo para referencia como clase cobertura_analizada, NUNCA como fuente_primaria): ${params.canonicalUrl} (${params.input.medio}, fecha ${params.input.publicado_segun_medio})`,
    `Reglas estrictas:\n1. Una nota de un medio NUNCA es fuente_primaria, y un comunicado oficial es fuente_declarativa (nunca reemplaza al texto original).\n2. Si la norma no existe o no hay respaldo primario posible devuelve veredicto="sin_base"; si la norma debería existir pero no lograste localizar su URL devuelve veredicto="fuente_no_localizada".\n3. Toda cita_corta debe tener <= 15 palabras y existir textualmente en el contenido de fuente_url.\n4. Responde SOLO JSON válido con:\n{"libro":[{"afirmacion_id":"A1","evidencia":{"fuente_url":"https://...","ubicacion":"","cita_corta":"<=15 palabras o null","dato":""},"estado":"documentado|atribuido|inferido|no_verificado|contradice","nota":""}],"cifras":[{"valor":"","unidad":"","periodo":"","base_comparativa":"","fuente_url":"https://..."}],"fuentes":[{"url":"https://...","clase":"fuente_primaria|fuente_declarativa|cobertura_analizada|contexto","organismo":"","fecha_documento":"YYYY-MM-DD"}],"hallazgos":[{"tipo":"error_factual|omision_relevante|encuadre_discutible|consistente","afirmacion_id":"A1","dato_correcto":"","fuente_url":"https://...","gravedad":"alta|media|baja"}],"veredicto":"con_hallazgos|sin_hallazgos|sin_base|fuente_no_localizada"}`,
  ].join('\n\n');

  const res = await callWithZodRetry(
    'VERIFICADOR',
    {
      systemPrompt: VERIFICADOR_SYSTEM_PROMPT,
      userPrompt,
      promptVersion: PROMPT_VERSIONS.VERIFICADOR,
      maxAttempts: 2,
      temperature: 0.1,
    },
    VerificadorOutputSchema,
    deps,
  );

  const hasPrimaria = res.data.fuentes.some((f) => f.clase === 'fuente_primaria');
  const sinBase = res.data.veredicto === 'sin_base' || !hasPrimaria;

  return {
    verificacion: res.data,
    modelo: res.modelo,
    promptVersion: res.promptVersion,
    tokensTotal: res.tokensTotal,
    sinBase,
  };
}

export function selectDraftFormato(hallazgosValidos: readonly ValidatedHallazgoEntry[], libroValido: readonly ValidatedLibroEntry[]): Formato {
  const highOrMedium = hallazgosValidos.filter((h) => h.gravedad === 'alta' || h.gravedad === 'media').length;
  return highOrMedium >= 2 || libroValido.length >= 3 ? 'informe' : 'nota_breve';
}

export function buildDraftValidationNotas(params: {
  titularPieza: string;
  medioAnalizado: string;
  publicadoSegunMedio: string;
  urlPieza?: string;
  afirmaciones?: readonly AnalistaOutput['afirmaciones'][number][];
  controles: ControlesResult;
  observacionesEditor: readonly string[];
  notasHumanasAcumuladas: readonly string[];
}): {
  formato: Formato;
  libroValido: ValidatedLibroEntry[];
  hallazgosValidos: ValidatedHallazgoEntry[];
  cifrasValidas: ControlesResult['cifras'];
  citasLibro: Array<{ texto: string; url: string }>;
  citasPieza: Array<{ texto: string; url: string }>;
  exigeCitaPiezaPorAcusacion: boolean;
  soloCitasTercerosNoAsumidas: boolean;
  hallazgoErrorComprobado: boolean;
  corpusNotas: string;
  evidenciasRespaldadas: string[];
} {
  const libroValido = params.controles.libro.filter((l) => l.validado_en_codigo);
  const hallazgosValidos = params.controles.hallazgos.filter((h) => h.validado_en_codigo);
  const cifrasValidas = params.controles.cifras.filter((c) => c.validado_en_codigo);
  const formato = selectDraftFormato(hallazgosValidos, libroValido);
  const afById = new Map((params.afirmaciones ?? []).map((a) => [a.id, a]));
  const piezaUrl = params.urlPieza || 'https://elironico.com';

  const citasLibro = libroValido
    .filter((l) => typeof l.evidencia.cita_corta === 'string' && l.evidencia.cita_corta.trim())
    .map((l) => ({ texto: l.evidencia.cita_corta!, url: l.evidencia.fuente_url }));

  const citasPieza: Array<{ texto: string; url: string }> = [];
  for (const h of hallazgosValidos) {
    const q = (h.cita_pieza ?? afById.get(h.afirmacion_id)?.cita_corta ?? '').trim();
    if (q) citasPieza.push({ texto: q, url: piezaUrl });
  }
  const errorHallazgos = hallazgosValidos.filter((h) => h.tipo === 'error_factual');
  const exigeCitaPiezaPorAcusacion =
    errorHallazgos.length > 0 && errorHallazgos.some((h) => Boolean((h.cita_pieza ?? afById.get(h.afirmacion_id)?.cita_corta ?? '').trim()));
  const soloCitasTercerosNoAsumidas =
    hallazgosValidos.some((h) => h.es_cita_de_tercero === true && h.medio_la_hace_suya !== true)
    && errorHallazgos.length === 0;
  const hallazgoErrorComprobado = errorHallazgos.length > 0;

  const corpusNotas = [
    params.titularPieza,
    params.medioAnalizado,
    params.publicadoSegunMedio,
    ...params.observacionesEditor,
    ...params.notasHumanasAcumuladas,
    ...libroValido.map((l) => `${l.afirmacion_id} ${l.evidencia.dato} ${l.evidencia.ubicacion} ${l.nota}`),
    ...hallazgosValidos.map((h) => `${h.afirmacion_id} ${h.cita_pieza ?? ''} ${h.dato_correcto} ${h.tipo} ${h.fuente_url}`),
    ...cifrasValidas.map((c) => `${c.valor} ${c.unidad} ${c.periodo} ${c.base_comparativa}`),
    ...params.controles.fuentes.map((f) => `${f.organismo} ${f.fecha_documento} ${f.url}`),
  ].join(' ');

  const evidenciasRespaldadas = [
    ...params.controles.fuentes.filter((f) => f.clase === 'fuente_primaria').flatMap((f) => [f.organismo, f.url]),
    ...hallazgosValidos.map((h) => h.fuente_url),
  ];

  return {
    formato,
    libroValido,
    hallazgosValidos,
    cifrasValidas,
    citasLibro,
    citasPieza,
    exigeCitaPiezaPorAcusacion,
    soloCitasTercerosNoAsumidas,
    hallazgoErrorComprobado,
    corpusNotas,
    evidenciasRespaldadas,
  };
}

export async function runEtapa3Redactor(
  params: {
    genero: PipelineGenero;
    titularPieza: string;
    medioAnalizado: string;
    publicadoSegunMedio: string;
    controles: ControlesResult;
    observacionesEditor: readonly string[];
    notasHumanasAcumuladas: readonly string[];
    instruccionesAuditor?: readonly string[];
    borradorPrevio?: RedactorDraft | null;
    aperturasPrevias: string[];
  },
  deps: StageContextDeps,
): Promise<{
  notasInsuficientes: boolean;
  borrador: RedactorDraft | null;
  modelo: string;
  promptVersion: string;
  tokensTotal: number;
  validationErrors: string[];
}> {
  const {
    formato,
    libroValido,
    hallazgosValidos,
    cifrasValidas,
    citasLibro,
    citasPieza,
    exigeCitaPiezaPorAcusacion,
    soloCitasTercerosNoAsumidas,
    hallazgoErrorComprobado,
    corpusNotas,
    evidenciasRespaldadas,
  } = buildDraftValidationNotas({
    titularPieza: params.titularPieza,
    medioAnalizado: params.medioAnalizado,
    publicadoSegunMedio: params.publicadoSegunMedio,
    controles: params.controles,
    observacionesEditor: params.observacionesEditor,
    notasHumanasAcumuladas: params.notasHumanasAcumuladas,
  });
  const regla = REGLAS[formato];

  const bloquesTexto = regla.bloques
    .map((b, idx) => `${idx + 1}. ${b} (${regla.porParrafo[idx]!.min}–${regla.porParrafo[idx]!.max} palabras)`)
    .join('\n');

  const invoker: RoleInvoker = deps.invokeRole ?? callPipelineRoleGemini;
  let extraFeedback = '';
  let tokensTotal = 0;
  let lastErrors: string[] = [];

  for (let attempt = 0; attempt <= MAX_ZOD_RETRIES; attempt += 1) {
    // IMPORTANTE: Solo recibe el libro validado, hallazgos validados, cifras validadas, fuentes y observaciones.
    // JAMÁS recibe el texto de la pieza ajena.
    const prompt = [
      `Formato obligatorio: ${formato} (${regla.bloques.length} párrafos exactos; total ${regla.total.min}–${regla.total.max} palabras).`,
      `Bloques y rangos:\n${bloquesTexto}`,
      `Medio analizado: ${params.medioAnalizado} · Publicado según medio: ${params.publicadoSegunMedio} · Género: ${params.genero}`,
      wrapExternalDataForModel('Titular de referencia de la pieza', params.titularPieza, 300),
      `LIBRO DE EVIDENCIAS VALIDADO:\n${JSON.stringify(libroValido)}`,
      `HALLAZGOS VALIDADOS:\n${JSON.stringify(hallazgosValidos)}`,
      `CIFRAS VALIDADAS:\n${JSON.stringify(cifrasValidas)}`,
      `FUENTES VALIDADAS:\n${JSON.stringify(params.controles.fuentes)}`,
      `OBSERVACIONES DEL EDITOR:\n${JSON.stringify(params.observacionesEditor)}`,
      params.notasHumanasAcumuladas.length > 0
        ? `NOTAS HUMANAS ACUMULADAS (obligatorio atender):\n${params.notasHumanasAcumuladas.map((n, i) => `${i + 1}. ${n}`).join('\n')}`
        : '',
      params.instruccionesAuditor && params.instruccionesAuditor.length > 0
        ? `INSTRUCCIONES DE CORRECCIÓN DE LA AUDITORA:\n${params.instruccionesAuditor.map((i, idx) => `${idx + 1}. ${i}`).join('\n')}`
        : '',
      params.borradorPrevio ? `BORRADOR PREVIO A CORREGIR:\n${JSON.stringify(params.borradorPrevio)}` : '',
      params.aperturasPrevias.length > 0
        ? `NO repitas estas aperturas recientes: ${params.aperturasPrevias.slice(0, 20).join(' | ')}`
        : '',
      `Citas literales permitidas (<= 15 palabras): ${JSON.stringify(citasLibro)}`,
      `Esquema JSON estricto:\n{"formato":"${formato}","titulo":"<=90 chars","bajada":"<=35 palabras","meta_descripcion":"<=155 chars oración completa sin autoelogios","derecho_a_replica":"texto breve si gravedad alta o null","parrafos":[...]} o {"error":"notas_insuficientes"}`,
      extraFeedback,
    ]
      .filter(Boolean)
      .join('\n\n');

    let callResult: RoleCallResult;
    try {
      callResult = await invoker('REDACTOR', {
        systemPrompt: REDACTOR_SYSTEM_PROMPT,
        userPrompt: prompt,
        promptVersion: PROMPT_VERSIONS.REDACTOR,
        ejecucionId: deps.ejecucionId,
        env: deps.env,
        fetcher: deps.fetcher,
        sleeper: deps.sleeper,
        ledger: deps.ledger,
        onQuotaWarning: deps.onQuotaWarning,
      });
    } catch (err) {
      if (err instanceof PipelineProviderFormatError && attempt < MAX_ZOD_RETRIES) {
        extraFeedback = `ERROR FORMATO: ${err.message}. Devuelve solo JSON válido.`;
        continue;
      }
      throw err;
    }
    tokensTotal += callResult.tokensEntrada + callResult.tokensSalida;

    let decoded: unknown;
    try {
      decoded = JSON.parse(callResult.rawText);
    } catch {
      lastErrors = ['La respuesta del Redactor no fue JSON válido.'];
      extraFeedback = `ERRORES ANTERIORES:\n- ${lastErrors[0]}`;
      continue;
    }

    const unionParsed = RedactorResponseSchema.safeParse(decoded);
    if (!unionParsed.success) {
      lastErrors = unionParsed.error.issues.map((i) => `${i.path.join('.')}: ${i.message}`);
      extraFeedback = `ERRORES DE ESQUEMA:\n${lastErrors.map((e) => `- ${e}`).join('\n')}`;
      continue;
    }

    if ('error' in unionParsed.data) {
      return {
        notasInsuficientes: true,
        borrador: null,
        modelo: callResult.modelo,
        promptVersion: callResult.promptVersion,
        tokensTotal,
        validationErrors: ['Redactor indicó notas_insuficientes.'],
      };
    }

    const draft = unionParsed.data;
    if (draft.formato !== formato) {
      lastErrors = [`Se exigía formato ${formato}, devolvió ${draft.formato}.`];
      extraFeedback = `ERRORES:\n- ${lastErrors[0]}`;
      continue;
    }

    const val = validarBorrador(
      {
        formato: draft.formato,
        titulo: draft.titulo,
        bajada: draft.bajada,
        meta_descripcion: draft.meta_descripcion,
        parrafos: draft.parrafos,
      },
      {
        mediosAnalizados: [params.medioAnalizado],
        evidenciasRespaldadas,
        citas: citasLibro,
        citasPieza,
        exigeCitaPiezaPorAcusacion,
        soloCitasTercerosNoAsumidas,
        hallazgoErrorComprobado,
        textoNotas: corpusNotas,
      },
      params.aperturasPrevias,
    );

    if (val.ok) {
      return {
        notasInsuficientes: false,
        borrador: draft,
        modelo: callResult.modelo,
        promptVersion: callResult.promptVersion,
        tokensTotal,
        validationErrors: [],
      };
    }

    lastErrors = val.errores;
    extraFeedback = `ERRORES DEL VALIDADOR EDITORIAL QUE DEBES CORREGIR:\n${lastErrors.map((e) => `- ${e}`).join('\n')}`;
  }

  return {
    notasInsuficientes: false,
    borrador: null,
    modelo: '',
    promptVersion: PROMPT_VERSIONS.REDACTOR,
    tokensTotal,
    validationErrors: lastErrors.length > 0 ? lastErrors : ['Redactor no superó validación estructural.'],
  };
}

export function evaluateAuditorDecision(auditor: AuditorOutput): {
  effectiveVerdict: 'aprobado' | 'corregir' | 'rechazar';
  allScoresAtLeast8: boolean;
  fabricatedDataDetected: boolean;
} {
  const scores = Object.values(auditor.puntajes);
  const allScoresAtLeast8 = scores.every((s) => s >= 8);
  const noStrongObjections = auditor.objeciones_fuertes.length === 0;
  const fabricatedRe = /\b(datos?\s+inventad|invent[oó]\s+(?:un|una|datos?|cifras?|citas?)|fuera\s+del\s+libro|cita\s+inexistente|no\s+existe\s+en\s+la\s+fuente|fabricad[oa])/i;
  const fabricatedDataDetected = auditor.veredicto === 'rechazar'
    && (
      fabricatedRe.test(auditor.resumen_para_dueno)
      || auditor.problemas.some((p) => fabricatedRe.test(p.motivo))
      || auditor.instrucciones_correccion.some((i) => fabricatedRe.test(i))
    );

  if (auditor.veredicto === 'rechazar') {
    return { effectiveVerdict: 'rechazar', allScoresAtLeast8, fabricatedDataDetected };
  }
  if (auditor.veredicto === 'aprobado' && allScoresAtLeast8 && noStrongObjections) {
    return { effectiveVerdict: 'aprobado', allScoresAtLeast8, fabricatedDataDetected: false };
  }
  return { effectiveVerdict: 'corregir', allScoresAtLeast8, fabricatedDataDetected: false };
}

export async function runEtapa4Auditor(
  params: {
    borrador: RedactorDraft;
    controles: ControlesResult;
    ciclo: number;
  },
  deps: StageContextDeps,
): Promise<{
  auditor: AuditorOutput;
  modelo: string;
  promptVersion: string;
  tokensTotal: number;
  decision: ReturnType<typeof evaluateAuditorDecision>;
}> {
  const libroValido = params.controles.libro.filter((l) => l.validado_en_codigo);
  const hallazgosValidos = params.controles.hallazgos.filter((h) => h.validado_en_codigo);

  const userPrompt = [
    `Ciclo de revisión actual: ${params.ciclo}`,
    `BORRADOR A AUDITAR:\n${JSON.stringify(params.borrador)}`,
    `LIBRO VALIDADO:\n${JSON.stringify(libroValido)}`,
    `HALLAZGOS VALIDADOS:\n${JSON.stringify(hallazgosValidos)}`,
    `CIFRAS VALIDADAS:\n${JSON.stringify(params.controles.cifras.filter((c) => c.validado_en_codigo))}`,
    `Ejecuta Pasada A (fidelidad, cifras/citas, cero intenciones, trato equitativo) y Pasada B (refutación: mejor objeción contra cada crítica; ¿el titular es solo breve o hay explicación inocente?).`,
    `Regla estricta: "aprobado" exige todos los puntajes >= 8 y objeciones_fuertes=[].`,
    `Esquema JSON estricto:\n{"veredicto":"aprobado|corregir|rechazar","puntajes":{"fidelidad":0,"neutralidad":0,"cautela":0,"aporte":0,"fuentes":0,"claridad":0},"problemas":[{"fragmento":"","motivo":""}],"objeciones_fuertes":[""],"instrucciones_correccion":[""],"resumen_para_dueno":"<=40 palabras"}`,
  ].join('\n\n');

  const res = await callWithZodRetry(
    'AUDITOR',
    {
      systemPrompt: AUDITOR_SYSTEM_PROMPT,
      userPrompt,
      promptVersion: PROMPT_VERSIONS.AUDITOR,
      maxAttempts: 2,
      temperature: 0.1,
    },
    AuditorOutputSchema,
    deps,
  );

  return {
    auditor: res.data,
    modelo: res.modelo,
    promptVersion: res.promptVersion,
    tokensTotal: res.tokensTotal,
    decision: evaluateAuditorDecision(res.data),
  };
}
