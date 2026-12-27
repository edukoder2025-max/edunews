import { randomUUID } from 'node:crypto';
import { evaluatePublicationCadence } from '../editorial-cadence';
import type { PublishedOutletWindowRecord } from '../editorial-concentration';
import { esNombreRevisorHumano } from '../editorial-schemas';
import {
  ejecutarControlesPostVerificacion,
  type ControlesResult,
} from './controles';
import {
  runEtapa1Analista,
  runEtapa2Verificador,
  runEtapa3Redactor,
  runEtapa4Auditor,
  type RoleInvoker,
} from './etapas';
import {
  PipelineKeyConflictError,
  PipelineKeyConfigurationError,
  PipelineKeyExhaustedError,
  PipelineProviderResponseError,
  type PipelineQuotaLedger,
  type PipelineQuotaWarning,
} from './gemini-roles';
import {
  runEtapa0Preflight,
  type PreflightCachedMatch,
  type PreflightResult,
} from './preflight';
import type {
  AnalistaOutput,
  AuditorOutput,
  EstadoPipeline,
  PipelineGenero,
  PipelineRol,
  RadarPuntaje,
  RedactorDraft,
  VerificadorOutput,
} from './schemas';

export const MAX_CORRECTION_CYCLES = 3;

export interface StoredExecutionRecord {
  id: string;
  slug_informe: string | null;
  estado: EstadoPipeline;
  etapa: number;
  ciclos: number;
  url_pieza: string;
  url_canonica: string;
  url_hash: string;
  medio: string;
  medio_slug: string;
  publicado_segun_medio: string;
  visto_por_sistema: string;
  observaciones_editor: string[];
  citas_editor: Array<{ texto: string; url: string }>;
  fuentes_editor: Array<{
    url: string;
    clase: 'fuente_primaria' | 'fuente_declarativa' | 'cobertura_analizada' | 'contexto';
    organismo: string;
    fecha_documento?: string;
    revisada_por?: string | null;
  }>;
  genero: PipelineGenero | null;
  titular_pieza: string | null;
  encuadre: Record<string, unknown>;
  lectura_automatica: boolean;
  robots_permitido: boolean;
  tokens_por_clave: Record<string, number>;
  errores: string[];
  motivo_cierre: string | null;
  pausa_clave_rol: PipelineRol | null;
  pausa_motivo: string | null;
  informe_id: string | null;
  aprobado_por: string | null;
  aprobado_en: string | null;
  version_vista?: string | null;
  puntaje_radar?: RadarPuntaje | null;
  hipotesis_neutral?: string | null;
  riesgos?: string[];
  lote_descartadas?: Array<{ url?: string; medio: string; titular?: string; motivo: string }>;
  derecho_a_replica?: string | null;
  meta_descripcion?: string | null;
  creado_en: string;
  actualizado_en: string;
}

export interface StoredBorradorRecord {
  id: string;
  version: number;
  formato: 'informe' | 'nota_breve';
  titulo: string;
  bajada: string;
  parrafos: string[];
  modelo: string;
  prompt_version: string;
  creado_en: string;
}

export interface StoredAuditoriaRecord {
  id: string;
  borrador_id: string;
  ciclo: number;
  veredicto: 'aprobado' | 'corregir' | 'rechazar';
  puntajes: AuditorOutput['puntajes'];
  problemas: AuditorOutput['problemas'];
  objeciones_fuertes: string[];
  instrucciones_correccion: string[];
  resumen_para_dueno: string;
  modelo: string;
  prompt_version: string;
  creado_en: string;
}

export interface StoredNotaHumanaRecord {
  id: string;
  autor: string;
  decision: 'aprobar' | 'rechazar' | 'nota';
  nota: string;
  creado_en: string;
}

export interface FullExecutionSnapshot {
  execution: StoredExecutionRecord;
  afirmaciones: AnalistaOutput['afirmaciones'];
  controles: ControlesResult | null;
  borradores: StoredBorradorRecord[];
  auditorias: StoredAuditoriaRecord[];
  notas_humanas: StoredNotaHumanaRecord[];
}

export interface PipelineRepository extends PipelineQuotaLedger {
  listRecentPublishedOutlets(days?: number): Promise<PublishedOutletWindowRecord[]>;
  listRecentAperturas(limit?: number): Promise<string[]>;
  findCachedByUrlHash(urlHash: string): Promise<PreflightCachedMatch | null>;
  createExecution(data: Omit<StoredExecutionRecord, 'id' | 'creado_en' | 'actualizado_en'>): Promise<StoredExecutionRecord>;
  updateExecution(
    id: string,
    patch: Partial<Omit<StoredExecutionRecord, 'id' | 'creado_en'>>,
  ): Promise<StoredExecutionRecord>;
  getExecutionFull(id: string): Promise<FullExecutionSnapshot | null>;
  listExecutions(): Promise<FullExecutionSnapshot[]>;
  saveAfirmaciones(
    ejecucionId: string,
    afirmaciones: AnalistaOutput['afirmaciones'],
    meta: { modelo: string; promptVersion: string },
  ): Promise<void>;
  saveVerificationArtifacts(
    ejecucionId: string,
    controles: ControlesResult,
    meta: { modelo: string; promptVersion: string },
  ): Promise<void>;
  saveBorradorVersion(
    ejecucionId: string,
    version: number,
    borrador: RedactorDraft,
    meta: { modelo: string; promptVersion: string },
  ): Promise<StoredBorradorRecord>;
  saveAuditoria(
    ejecucionId: string,
    borradorId: string,
    ciclo: number,
    auditor: AuditorOutput,
    meta: { modelo: string; promptVersion: string },
  ): Promise<StoredAuditoriaRecord>;
  addHumanNote(
    ejecucionId: string,
    entry: { autor: string; decision: 'aprobar' | 'rechazar' | 'nota'; nota: string },
  ): Promise<StoredNotaHumanaRecord>;
  publishToInformes(params: {
    ejecucionId: string;
    slug: string;
    aprobadorNombre: string;
    borrador: StoredBorradorRecord;
    snapshot: FullExecutionSnapshot;
    nota?: string | null;
  }): Promise<{ informeId: string; slug: string }>;
}

export interface PipelineRunDeps {
  repo: PipelineRepository;
  env?: Record<string, string | undefined>;
  fetcher?: typeof fetch;
  sleeper?: (ms: number) => Promise<void>;
  invokeRole?: RoleInvoker;
  skipDnsLookup?: boolean;
  now?: () => Date;
  revalidatePublicPaths?: (slug: string) => Promise<void> | void;
}

export interface PipelineExecutionOutcome {
  ok: boolean;
  cachedHit?: boolean;
  paused?: boolean;
  execution: StoredExecutionRecord | null;
  preflight?: PreflightResult;
  warnings: string[];
  quotaWarnings: PipelineQuotaWarning[];
  error?: string;
}

function reconstructAnalistaFromSnapshot(snapshot: FullExecutionSnapshot): AnalistaOutput {
  const rawEnc = (snapshot.execution.encuadre ?? {}) as Record<string, unknown>;
  const asStrings = (v: unknown) => (Array.isArray(v) ? v.filter((x): x is string => typeof x === 'string') : []);
  const candRaw = Array.isArray(rawEnc.fuentes_primarias_candidatas)
    ? rawEnc.fuentes_primarias_candidatas
    : [];
  const fuentes_primarias_candidatas = candRaw
    .filter((item): item is { descripcion: string; organismo: string; url: string | null } =>
      Boolean(item && typeof item === 'object' && typeof (item as { descripcion?: unknown }).descripcion === 'string'),
    );

  return {
    genero: snapshot.execution.genero ?? 'noticia_dura',
    titular_pieza: snapshot.execution.titular_pieza ?? 'Cobertura periodística',
    afirmaciones: snapshot.afirmaciones,
    encuadre: {
      voces: asStrings(rawEnc.voces),
      lenguaje_cargado: asStrings(rawEnc.lenguaje_cargado),
      omisiones_sospechadas: asStrings(rawEnc.omisiones_sospechadas),
    },
    fuentes_primarias_candidatas,
    recomendacion: 'continuar',
  };
}

function reconstructInputFromExecution(execution: StoredExecutionRecord) {
  const rawEnc = (execution.encuadre ?? {}) as Record<string, unknown>;
  const enfoque = Array.isArray(rawEnc.enfoque_profesional)
    ? rawEnc.enfoque_profesional.filter((x): x is string => typeof x === 'string')
    : [];
  const prioridad = rawEnc.prioridad === 'alta' ? ('alta' as const) : ('normal' as const);
  const origen = rawEnc.origen === 'radar_diario' ? ('radar_diario' as const) : ('manual' as const);
  return {
    url: execution.url_pieza,
    medio: execution.medio,
    publicado_segun_medio: execution.publicado_segun_medio,
    observaciones: execution.observaciones_editor,
    citas_cortas: execution.citas_editor,
    fuentes_editor: execution.fuentes_editor,
    ...(execution.titular_pieza ? { titular_orientativo: execution.titular_pieza } : {}),
    enfoque_profesional: enfoque,
    prioridad,
    origen,
    ...(typeof rawEnc.motivo_seleccion === 'string' ? { motivo_seleccion: rawEnc.motivo_seleccion } : {}),
    ...(typeof rawEnc.lote_fecha === 'string' ? { lote_fecha: rawEnc.lote_fecha } : {}),
    afirmaciones_iniciales: [],
    riesgos: execution.riesgos ?? [],
    descartadas_lote: execution.lote_descartadas ?? [],
  };
}

function inferStageRole(estado: EstadoPipeline): PipelineRol {
  if (estado === 'analizado') return 'VERIFICADOR';
  if (estado === 'verificado' || estado === 'auditado') return 'REDACTOR';
  if (estado === 'redactado') return 'AUDITOR';
  return 'ANALISTA';
}

interface CycleStepResult {
  terminalState: EstadoPipeline | null;
  etapa: number;
  ciclo: number;
  motivo: string | null;
  tokens: Record<string, number>;
  savedDraft: StoredBorradorRecord | null;
  instruccionesAuditor: string[];
  pausedRol: PipelineRol | null;
  pausedReason: string | null;
}

async function runSingleRedactorAuditorCycle(
  params: {
    execution: StoredExecutionRecord;
    controles: ControlesResult;
    notasHumanas: string[];
    ciclo: number;
    draftVersion: number;
    borradorPrevio: RedactorDraft | null;
    instruccionesAuditor: string[];
    aperturasPrevias: string[];
  },
  deps: PipelineRunDeps,
  quotaWarnings: PipelineQuotaWarning[],
): Promise<CycleStepResult> {
  const { execution, controles, notasHumanas, ciclo } = params;
  const tokens = { ...execution.tokens_por_clave };
  const addTokens = (rol: PipelineRol, amount: number) => {
    tokens[rol] = (tokens[rol] ?? 0) + amount;
  };
  const stageDeps = {
    ejecucionId: execution.id,
    env: deps.env,
    fetcher: deps.fetcher,
    skipDnsLookup: deps.skipDnsLookup,
    sleeper: deps.sleeper,
    ledger: deps.repo,
    invokeRole: deps.invokeRole,
    onQuotaWarning: (w: PipelineQuotaWarning) => quotaWarnings.push(w),
  };

  let redactorRes: Awaited<ReturnType<typeof runEtapa3Redactor>>;
  try {
    redactorRes = await runEtapa3Redactor(
      {
        genero: execution.genero ?? 'noticia_dura',
        titularPieza: execution.titular_pieza ?? 'Cobertura periodística',
        medioAnalizado: execution.medio,
        publicadoSegunMedio: execution.publicado_segun_medio,
        controles,
        observacionesEditor: execution.observaciones_editor,
        notasHumanasAcumuladas: notasHumanas,
        instruccionesAuditor: params.instruccionesAuditor,
        borradorPrevio: params.borradorPrevio,
        aperturasPrevias: params.aperturasPrevias,
      },
      stageDeps,
    );
  } catch (err) {
    if (err instanceof PipelineKeyExhaustedError) {
      return {
        terminalState: execution.estado,
        etapa: 3,
        ciclo,
        motivo: err.message,
        tokens,
        savedDraft: null,
        instruccionesAuditor: params.instruccionesAuditor,
        pausedRol: err.rol,
        pausedReason: err.reason,
      };
    }
    throw err;
  }

  addTokens('REDACTOR', redactorRes.tokensTotal);

  if (redactorRes.notasInsuficientes) {
    return {
      terminalState: 'sin_base',
      etapa: 3,
      ciclo,
      motivo: 'Redactor devolvió notas_insuficientes; no se guarda como informe.',
      tokens,
      savedDraft: null,
      instruccionesAuditor: [],
      pausedRol: null,
      pausedReason: null,
    };
  }

  if (!redactorRes.borrador) {
    if (ciclo >= MAX_CORRECTION_CYCLES) {
      return {
        terminalState: 'necesita_humano',
        etapa: 3,
        ciclo,
        motivo: `Redactor no logró superar el validador tras ${MAX_CORRECTION_CYCLES} ciclos (${redactorRes.validationErrors.join('; ')}).`,
        tokens,
        savedDraft: null,
        instruccionesAuditor: redactorRes.validationErrors,
        pausedRol: null,
        pausedReason: null,
      };
    }
    return {
      terminalState: null,
      etapa: 3,
      ciclo,
      motivo: null,
      tokens,
      savedDraft: null,
      instruccionesAuditor: redactorRes.validationErrors,
      pausedRol: null,
      pausedReason: null,
    };
  }

  const savedDraft = await deps.repo.saveBorradorVersion(execution.id, params.draftVersion, redactorRes.borrador, {
    modelo: redactorRes.modelo,
    promptVersion: redactorRes.promptVersion,
  });
  await deps.repo.updateExecution(execution.id, {
    estado: 'redactado',
    etapa: 3,
    ciclos: ciclo,
    tokens_por_clave: tokens,
    pausa_clave_rol: null,
    pausa_motivo: null,
  });

  let auditorRes: Awaited<ReturnType<typeof runEtapa4Auditor>>;
  try {
    auditorRes = await runEtapa4Auditor(
      {
        borrador: redactorRes.borrador,
        controles,
        ciclo,
      },
      stageDeps,
    );
  } catch (err) {
    if (err instanceof PipelineKeyExhaustedError) {
      return {
        terminalState: 'redactado',
        etapa: 4,
        ciclo,
        motivo: err.message,
        tokens,
        savedDraft,
        instruccionesAuditor: [],
        pausedRol: err.rol,
        pausedReason: err.reason,
      };
    }
    throw err;
  }

  addTokens('AUDITOR', auditorRes.tokensTotal);
  await deps.repo.saveAuditoria(execution.id, savedDraft.id, ciclo, auditorRes.auditor, {
    modelo: auditorRes.modelo,
    promptVersion: auditorRes.promptVersion,
  });

  if (auditorRes.decision.effectiveVerdict === 'rechazar' && auditorRes.decision.fabricatedDataDetected) {
    return {
      terminalState: 'descartado',
      etapa: 4,
      ciclo,
      motivo: `Descartado por la Auditora por datos o citas no respaldadas en el libro: ${auditorRes.auditor.resumen_para_dueno}`,
      tokens,
      savedDraft,
      instruccionesAuditor: [],
      pausedRol: null,
      pausedReason: null,
    };
  }

  if (auditorRes.decision.effectiveVerdict === 'aprobado') {
    return {
      terminalState: 'pendiente_humano',
      etapa: 5,
      ciclo,
      motivo: null,
      tokens,
      savedDraft,
      instruccionesAuditor: [],
      pausedRol: null,
      pausedReason: null,
    };
  }

  const nextInstructions = [
    ...auditorRes.auditor.instrucciones_correccion,
    ...auditorRes.auditor.objeciones_fuertes.map((o) => `Responder objeción fuerte: ${o}`),
    ...auditorRes.auditor.problemas.map((p) => `${p.fragmento}: ${p.motivo}`),
  ];

  await deps.repo.updateExecution(execution.id, {
    estado: 'auditado',
    etapa: 4,
    ciclos: ciclo,
    tokens_por_clave: tokens,
    pausa_clave_rol: null,
    pausa_motivo: null,
  });

  if (ciclo >= MAX_CORRECTION_CYCLES) {
    return {
      terminalState: 'necesita_humano',
      etapa: 4,
      ciclo,
      motivo: `La Auditora no aprobó en ${MAX_CORRECTION_CYCLES} ciclos (${auditorRes.auditor.resumen_para_dueno}).`,
      tokens,
      savedDraft,
      instruccionesAuditor: nextInstructions,
      pausedRol: null,
      pausedReason: null,
    };
  }

  return {
    terminalState: null,
    etapa: 4,
    ciclo,
    motivo: null,
    tokens,
    savedDraft,
    instruccionesAuditor: nextInstructions,
    pausedRol: null,
    pausedReason: null,
  };
}

async function runRedactorAuditorLoop(
  params: {
    execution: StoredExecutionRecord;
    controles: ControlesResult;
    notasHumanas: string[];
    startingVersion: number;
  },
  deps: PipelineRunDeps,
  quotaWarnings: PipelineQuotaWarning[],
): Promise<{
  finalState: EstadoPipeline;
  etapa: number;
  ciclos: number;
  motivo: string | null;
  tokensPorClave: Record<string, number>;
  pausedRol: PipelineRol | null;
  pausedReason: string | null;
}> {
  const aperturasPrevias = await deps.repo.listRecentAperturas(30);
  let lastDraft: RedactorDraft | null = null;
  let lastVersion = params.startingVersion;
  let instruccionesAuditor: string[] = [];
  let workingExecution = params.execution;

  for (let ciclo = 1; ciclo <= MAX_CORRECTION_CYCLES; ciclo += 1) {
    const step = await runSingleRedactorAuditorCycle(
      {
        execution: workingExecution,
        controles: params.controles,
        notasHumanas: params.notasHumanas,
        ciclo,
        draftVersion: lastVersion + 1,
        borradorPrevio: lastDraft,
        instruccionesAuditor,
        aperturasPrevias,
      },
      deps,
      quotaWarnings,
    );

    if (step.savedDraft) {
      lastVersion += 1;
      lastDraft = {
        formato: step.savedDraft.formato,
        titulo: step.savedDraft.titulo,
        bajada: step.savedDraft.bajada,
        parrafos: step.savedDraft.parrafos,
      };
    }
    workingExecution = { ...workingExecution, tokens_por_clave: step.tokens };
    instruccionesAuditor = step.instruccionesAuditor;

    if (step.terminalState) {
      return {
        finalState: step.terminalState,
        etapa: step.etapa,
        ciclos: step.ciclo,
        motivo: step.motivo,
        tokensPorClave: step.tokens,
        pausedRol: step.pausedRol,
        pausedReason: step.pausedReason,
      };
    }
  }

  return {
    finalState: 'necesita_humano',
    etapa: 4,
    ciclos: MAX_CORRECTION_CYCLES,
    motivo: 'Ciclo agotado sin convergencia.',
    tokensPorClave: workingExecution.tokens_por_clave,
    pausedRol: null,
    pausedReason: null,
  };
}

/** Ejecuta de principio a fin el pipeline de 4 etapas desde /admin (Etapas 0 -> 1 -> 2 -> controles -> 3 <-> 4). */
export async function runPipelineFromStart(
  rawInput: unknown,
  deps: PipelineRunDeps,
): Promise<PipelineExecutionOutcome> {
  const quotaWarnings: PipelineQuotaWarning[] = [];
  const recentOutlets = await deps.repo.listRecentPublishedOutlets(30);

  const { input, preflight } = await runEtapa0Preflight(rawInput, {
    recentOutlets,
    findCachedByUrlHash: (hash) => deps.repo.findCachedByUrlHash(hash),
    fetcher: deps.fetcher,
    skipDnsLookup: deps.skipDnsLookup,
    env: deps.env,
    now: deps.now,
  });

  if (!preflight.ok || !input || !preflight.curatedOutlet) {
    return {
      ok: false,
      execution: null,
      preflight,
      warnings: preflight.warnings,
      quotaWarnings,
      error: preflight.errors.join(' ') || 'Preflight fallido.',
    };
  }

  if (preflight.cachedExecution) {
    const existing = await deps.repo.getExecutionFull(preflight.cachedExecution.ejecucionId);
    if (existing) {
      return {
        ok: true,
        cachedHit: true,
        execution: existing.execution,
        preflight,
        warnings: preflight.warnings,
        quotaWarnings,
      };
    }
  }

  let execution = await deps.repo.createExecution({
    slug_informe: `informe-${randomUUID()}`,
    estado: 'preflight_ok',
    etapa: 0,
    ciclos: 0,
    url_pieza: input.url,
    url_canonica: preflight.canonicalUrl,
    url_hash: preflight.urlHash,
    medio: preflight.curatedOutlet.name,
    medio_slug: preflight.curatedOutlet.slug,
    publicado_segun_medio: preflight.publicadoSegunMedio,
    visto_por_sistema: preflight.vistoPorSistema,
    observaciones_editor: input.observaciones,
    citas_editor: input.citas_cortas,
    fuentes_editor: input.fuentes_editor,
    genero: null,
    titular_pieza: input.titular_orientativo ?? null,
    encuadre: {},
    lectura_automatica: preflight.lecturaAutomatica,
    robots_permitido: preflight.robotsPermitido,
    tokens_por_clave: {},
    errores: [],
    motivo_cierre: null,
    pausa_clave_rol: null,
    pausa_motivo: null,
    informe_id: null,
    aprobado_por: null,
    aprobado_en: null,
  });

  const stageDeps = {
    ejecucionId: execution.id,
    env: deps.env,
    fetcher: deps.fetcher,
    skipDnsLookup: deps.skipDnsLookup,
    sleeper: deps.sleeper,
    ledger: deps.repo,
    invokeRole: deps.invokeRole,
    onQuotaWarning: (w: PipelineQuotaWarning) => quotaWarnings.push(w),
  };

  try {
    // ETAPA 1 — ANALISTA
    const e1 = await runEtapa1Analista(
      {
        input,
        canonicalUrl: preflight.canonicalUrl,
        publicadoSegunMedio: preflight.publicadoSegunMedio,
        transientText: preflight.transientArticleSummaryForAnalista,
      },
      stageDeps,
    );
    const tokens: Record<string, number> = { ANALISTA: e1.tokensTotal };
    await deps.repo.saveAfirmaciones(execution.id, e1.analista.afirmaciones, {
      modelo: e1.modelo,
      promptVersion: e1.promptVersion,
    });

    if (e1.gateStatus !== 'continuar') {
      execution = await deps.repo.updateExecution(execution.id, {
        estado: e1.gateStatus,
        etapa: 1,
        genero: e1.analista.genero,
        titular_pieza: e1.analista.titular_pieza,
        encuadre: {
          ...e1.analista.encuadre,
          fuentes_primarias_candidatas: e1.analista.fuentes_primarias_candidatas,
        },
        tokens_por_clave: tokens,
        motivo_cierre: e1.gateReason,
      });
      return { ok: true, execution, preflight, warnings: preflight.warnings, quotaWarnings };
    }

    execution = await deps.repo.updateExecution(execution.id, {
      estado: 'analizado',
      etapa: 1,
      genero: e1.analista.genero,
      titular_pieza: e1.analista.titular_pieza,
      encuadre: {
        ...e1.analista.encuadre,
        fuentes_primarias_candidatas: e1.analista.fuentes_primarias_candidatas,
      },
      tokens_por_clave: tokens,
    });

    // ETAPA 2 — VERIFICADOR
    const e2 = await runEtapa2Verificador(
      {
        analista: e1.analista,
        input,
        canonicalUrl: preflight.canonicalUrl,
      },
      stageDeps,
    );
    tokens.VERIFICADOR = e2.tokensTotal;

    if (e2.sinBase) {
      execution = await deps.repo.updateExecution(execution.id, {
        estado: 'sin_base',
        etapa: 2,
        tokens_por_clave: tokens,
        motivo_cierre: 'El Verificador determinó veredicto sin_base (sin fuente primaria contrastable). No se redacta informe.',
      });
      return { ok: true, execution, preflight, warnings: preflight.warnings, quotaWarnings };
    }

    // CONTROLES DETERMINISTAS EN CÓDIGO
    const controles = await ejecutarControlesPostVerificacion(e2.verificacion as VerificadorOutput, {
      publicadoSegunMedio: preflight.publicadoSegunMedio,
      vistoPorSistema: preflight.vistoPorSistema,
      afirmaciones: e1.analista.afirmaciones,
      fetcher: deps.fetcher,
      skipDnsLookup: deps.skipDnsLookup,
    });

    await deps.repo.saveVerificationArtifacts(execution.id, controles, {
      modelo: e2.modelo,
      promptVersion: e2.promptVersion,
    });

    if (controles.sinHallazgos) {
      execution = await deps.repo.updateExecution(execution.id, {
        estado: 'sin_hallazgos',
        etapa: 2,
        tokens_por_clave: tokens,
        errores: controles.erroresControl,
        motivo_cierre: controles.motivoSinHallazgos,
      });
      return { ok: true, execution, preflight, warnings: preflight.warnings, quotaWarnings };
    }

    execution = await deps.repo.updateExecution(execution.id, {
      estado: 'verificado',
      etapa: 2,
      tokens_por_clave: tokens,
      errores: controles.erroresControl,
    });

    // ETAPAS 3 <-> 4 — REDACTOR ↔ AUDITORA
    const loopResult = await runRedactorAuditorLoop(
      {
        execution,
        controles,
        notasHumanas: [],
        startingVersion: 0,
      },
      deps,
      quotaWarnings,
    );

    execution = await deps.repo.updateExecution(execution.id, {
      estado: loopResult.finalState,
      etapa: loopResult.etapa,
      ciclos: loopResult.ciclos,
      motivo_cierre: loopResult.motivo,
      tokens_por_clave: loopResult.tokensPorClave,
      pausa_clave_rol: loopResult.pausedRol,
      pausa_motivo: loopResult.pausedReason,
    });

    return {
      ok: !loopResult.pausedRol,
      paused: Boolean(loopResult.pausedRol),
      execution,
      preflight,
      warnings: preflight.warnings,
      quotaWarnings,
      ...(loopResult.pausedReason ? { error: loopResult.pausedReason } : {}),
    };
  } catch (err) {
    if (err instanceof PipelineKeyExhaustedError) {
      execution = await deps.repo.updateExecution(execution.id, {
        pausa_clave_rol: err.rol,
        pausa_motivo: err.reason,
        motivo_cierre: err.message,
      });
      return {
        ok: false,
        paused: true,
        execution,
        preflight,
        warnings: preflight.warnings,
        quotaWarnings,
        error: err.message,
      };
    }
    if (err instanceof PipelineKeyConflictError || err instanceof PipelineKeyConfigurationError) {
      execution = await deps.repo.updateExecution(execution.id, {
        estado: 'descartado',
        motivo_cierre: err.message,
      });
      return {
        ok: false,
        execution,
        preflight,
        warnings: preflight.warnings,
        quotaWarnings,
        error: err.message,
      };
    }
    if (err instanceof PipelineProviderResponseError) {
      const pausedRol = inferStageRole(execution.estado);
      execution = await deps.repo.updateExecution(execution.id, {
        pausa_clave_rol: pausedRol,
        pausa_motivo: `${err.message}. Podés reanudar desde esta etapa sin perder lo avanzado.`,
        errores: [...execution.errores, err.message],
      });
      return {
        ok: false,
        paused: true,
        execution,
        preflight,
        warnings: preflight.warnings,
        quotaWarnings,
        error: err.message,
      };
    }
    const msg = err instanceof Error ? err.message : 'pipeline_error';
    execution = await deps.repo.updateExecution(execution.id, {
      estado: 'necesita_humano',
      errores: [...execution.errores, msg],
      motivo_cierre: msg,
    });
    return {
      ok: false,
      execution,
      preflight,
      warnings: preflight.warnings,
      quotaWarnings,
      error: msg,
    };
  }
}

/** Paso 0 + 1 independiente para /admin (evita timeout de Vercel al dividir por etapas). */
export async function startPipelineStage0And1(
  rawInput: unknown,
  deps: PipelineRunDeps,
): Promise<PipelineExecutionOutcome> {
  const quotaWarnings: PipelineQuotaWarning[] = [];
  const recentOutlets = await deps.repo.listRecentPublishedOutlets(30);
  const { input, preflight } = await runEtapa0Preflight(rawInput, {
    recentOutlets,
    findCachedByUrlHash: (hash) => deps.repo.findCachedByUrlHash(hash),
    fetcher: deps.fetcher,
    skipDnsLookup: deps.skipDnsLookup,
    env: deps.env,
    now: deps.now,
  });

  if (!preflight.ok || !input || !preflight.curatedOutlet) {
    return {
      ok: false,
      execution: null,
      preflight,
      warnings: preflight.warnings,
      quotaWarnings,
      error: preflight.errors.join(' ') || 'Preflight fallido.',
    };
  }

  if (preflight.cachedExecution) {
    const existing = await deps.repo.getExecutionFull(preflight.cachedExecution.ejecucionId);
    if (existing) {
      return {
        ok: true,
        cachedHit: true,
        execution: existing.execution,
        preflight,
        warnings: preflight.warnings,
        quotaWarnings,
      };
    }
  }

  let execution = await deps.repo.createExecution({
    slug_informe: `informe-${randomUUID()}`,
    estado: 'preflight_ok',
    etapa: 0,
    ciclos: 0,
    url_pieza: input.url,
    url_canonica: preflight.canonicalUrl,
    url_hash: preflight.urlHash,
    medio: preflight.curatedOutlet.name,
    medio_slug: preflight.curatedOutlet.slug,
    publicado_segun_medio: preflight.publicadoSegunMedio,
    visto_por_sistema: preflight.vistoPorSistema,
    observaciones_editor: input.observaciones,
    citas_editor: input.citas_cortas,
    fuentes_editor: input.fuentes_editor,
    genero: null,
    titular_pieza: input.titular_orientativo ?? null,
    encuadre: {},
    lectura_automatica: preflight.lecturaAutomatica,
    robots_permitido: preflight.robotsPermitido,
    tokens_por_clave: {},
    errores: [],
    motivo_cierre: null,
    pausa_clave_rol: null,
    pausa_motivo: null,
    informe_id: null,
    aprobado_por: null,
    aprobado_en: null,
  });

  const stageDeps = {
    ejecucionId: execution.id,
    env: deps.env,
    fetcher: deps.fetcher,
    skipDnsLookup: deps.skipDnsLookup,
    sleeper: deps.sleeper,
    ledger: deps.repo,
    invokeRole: deps.invokeRole,
    onQuotaWarning: (w: PipelineQuotaWarning) => quotaWarnings.push(w),
  };

  try {
    const e1 = await runEtapa1Analista(
      {
        input,
        canonicalUrl: preflight.canonicalUrl,
        publicadoSegunMedio: preflight.publicadoSegunMedio,
        transientText: preflight.transientArticleSummaryForAnalista,
      },
      stageDeps,
    );
    const tokens: Record<string, number> = { ANALISTA: e1.tokensTotal };
    await deps.repo.saveAfirmaciones(execution.id, e1.analista.afirmaciones, {
      modelo: e1.modelo,
      promptVersion: e1.promptVersion,
    });

    const enrichedEncuadre = {
      ...e1.analista.encuadre,
      fuentes_primarias_candidatas: e1.analista.fuentes_primarias_candidatas,
    };

    if (e1.gateStatus !== 'continuar') {
      execution = await deps.repo.updateExecution(execution.id, {
        estado: e1.gateStatus,
        etapa: 1,
        genero: e1.analista.genero,
        titular_pieza: e1.analista.titular_pieza,
        encuadre: enrichedEncuadre,
        tokens_por_clave: tokens,
        motivo_cierre: e1.gateReason,
      });
      return { ok: true, execution, preflight, warnings: preflight.warnings, quotaWarnings };
    }

    execution = await deps.repo.updateExecution(execution.id, {
      estado: 'analizado',
      etapa: 1,
      genero: e1.analista.genero,
      titular_pieza: e1.analista.titular_pieza,
      encuadre: enrichedEncuadre,
      tokens_por_clave: tokens,
      pausa_clave_rol: null,
      pausa_motivo: null,
    });
    return { ok: true, execution, preflight, warnings: preflight.warnings, quotaWarnings };
  } catch (err) {
    if (err instanceof PipelineKeyExhaustedError) {
      execution = await deps.repo.updateExecution(execution.id, {
        pausa_clave_rol: err.rol,
        pausa_motivo: err.reason,
        motivo_cierre: err.message,
      });
      return { ok: false, paused: true, execution, preflight, warnings: preflight.warnings, quotaWarnings, error: err.message };
    }
    if (err instanceof PipelineKeyConflictError || err instanceof PipelineKeyConfigurationError) {
      execution = await deps.repo.updateExecution(execution.id, {
        estado: 'descartado',
        motivo_cierre: err.message,
      });
      return { ok: false, execution, preflight, warnings: preflight.warnings, quotaWarnings, error: err.message };
    }
    const msg = err instanceof Error ? err.message : 'pipeline_stage1_error';
    execution = await deps.repo.updateExecution(execution.id, {
      pausa_clave_rol: 'ANALISTA',
      pausa_motivo: `${msg}. Podés reintentar.`,
      errores: [...execution.errores, msg],
    });
    return { ok: false, paused: true, execution, preflight, warnings: preflight.warnings, quotaWarnings, error: msg };
  }
}

/** Avanza exactamente UNA etapa (Etapa 2 o un ciclo 3↔4) desde el estado persistido. */
export async function advancePipelineOneStage(
  ejecucionId: string,
  deps: PipelineRunDeps,
): Promise<PipelineExecutionOutcome> {
  const quotaWarnings: PipelineQuotaWarning[] = [];
  const snapshot = await deps.repo.getExecutionFull(ejecucionId);
  if (!snapshot) {
    return { ok: false, execution: null, warnings: [], quotaWarnings, error: 'Ejecución no encontrada.' };
  }

  let execution = snapshot.execution;
  const stageDeps = {
    ejecucionId: execution.id,
    env: deps.env,
    fetcher: deps.fetcher,
    skipDnsLookup: deps.skipDnsLookup,
    sleeper: deps.sleeper,
    ledger: deps.repo,
    invokeRole: deps.invokeRole,
    onQuotaWarning: (w: PipelineQuotaWarning) => quotaWarnings.push(w),
  };

  try {
    if (
      execution.estado === 'tema_cargado'
      || execution.estado === 'preflight_ok'
      || execution.estado === 'aprobada_por_humano'
    ) {
      const input = reconstructInputFromExecution(execution);
      const e1 = await runEtapa1Analista(
        {
          input,
          canonicalUrl: execution.url_canonica,
          publicadoSegunMedio: execution.publicado_segun_medio,
          transientText: null,
        },
        stageDeps,
      );
      const tokens = {
        ...execution.tokens_por_clave,
        ANALISTA: (execution.tokens_por_clave.ANALISTA ?? 0) + e1.tokensTotal,
      };
      await deps.repo.saveAfirmaciones(execution.id, e1.analista.afirmaciones, {
        modelo: e1.modelo,
        promptVersion: e1.promptVersion,
      });

      const enrichedEncuadre = {
        ...execution.encuadre,
        ...e1.analista.encuadre,
        fuentes_primarias_candidatas: e1.analista.fuentes_primarias_candidatas,
      };

      if (e1.gateStatus !== 'continuar') {
        execution = await deps.repo.updateExecution(execution.id, {
          estado: e1.gateStatus,
          etapa: 1,
          genero: e1.analista.genero,
          titular_pieza: e1.analista.titular_pieza,
          encuadre: enrichedEncuadre,
          tokens_por_clave: tokens,
          motivo_cierre: e1.gateReason,
          pausa_clave_rol: null,
          pausa_motivo: null,
        });
        return { ok: true, execution, warnings: [], quotaWarnings };
      }

      execution = await deps.repo.updateExecution(execution.id, {
        estado: 'analizado',
        etapa: 1,
        genero: e1.analista.genero,
        titular_pieza: e1.analista.titular_pieza,
        encuadre: enrichedEncuadre,
        tokens_por_clave: tokens,
        pausa_clave_rol: null,
        pausa_motivo: null,
      });
      return { ok: true, execution, warnings: [], quotaWarnings };
    }

    if (execution.estado === 'analizado') {
      const analista = reconstructAnalistaFromSnapshot(snapshot);
      const input = reconstructInputFromExecution(execution);
      const e2 = await runEtapa2Verificador(
        { analista, input, canonicalUrl: execution.url_canonica },
        stageDeps,
      );
      const tokens = {
        ...execution.tokens_por_clave,
        VERIFICADOR: (execution.tokens_por_clave.VERIFICADOR ?? 0) + e2.tokensTotal,
      };

      if (e2.sinBase) {
        execution = await deps.repo.updateExecution(execution.id, {
          estado: 'sin_base',
          etapa: 2,
          tokens_por_clave: tokens,
          pausa_clave_rol: null,
          pausa_motivo: null,
          motivo_cierre: 'El Verificador determinó veredicto sin_base (sin fuente primaria contrastable). No se redacta informe.',
        });
        return { ok: true, execution, warnings: [], quotaWarnings };
      }

      const controles = await ejecutarControlesPostVerificacion(e2.verificacion as VerificadorOutput, {
        publicadoSegunMedio: execution.publicado_segun_medio,
        vistoPorSistema: execution.visto_por_sistema,
        afirmaciones: snapshot.afirmaciones,
        fetcher: deps.fetcher,
        skipDnsLookup: deps.skipDnsLookup,
      });

      await deps.repo.saveVerificationArtifacts(execution.id, controles, {
        modelo: e2.modelo,
        promptVersion: e2.promptVersion,
      });

      if (controles.sinHallazgos) {
        execution = await deps.repo.updateExecution(execution.id, {
          estado: 'sin_hallazgos',
          etapa: 2,
          tokens_por_clave: tokens,
          errores: controles.erroresControl,
          pausa_clave_rol: null,
          pausa_motivo: null,
          motivo_cierre: controles.motivoSinHallazgos,
        });
        return { ok: true, execution, warnings: [], quotaWarnings };
      }

      execution = await deps.repo.updateExecution(execution.id, {
        estado: 'verificado',
        etapa: 2,
        tokens_por_clave: tokens,
        errores: controles.erroresControl,
        pausa_clave_rol: null,
        pausa_motivo: null,
      });
      return { ok: true, execution, warnings: [], quotaWarnings };
    }

    if (execution.estado === 'verificado' || execution.estado === 'auditado' || execution.estado === 'redactado') {
      if (!snapshot.controles) {
        execution = await deps.repo.updateExecution(execution.id, {
          estado: 'necesita_humano',
          motivo_cierre: 'Falta el libro de evidencias validado para redactar/auditar.',
        });
        return { ok: false, execution, warnings: [], quotaWarnings, error: execution.motivo_cierre ?? undefined };
      }

      const aperturasPrevias = await deps.repo.listRecentAperturas(30);
      const lastDraftRow = snapshot.borradores[snapshot.borradores.length - 1];
      const lastAuditRow = snapshot.auditorias[snapshot.auditorias.length - 1];
      const notasHumanas = snapshot.notas_humanas.map((n) => `${n.autor}: ${n.nota}`);
      const nextCiclo = (execution.estado === 'auditado' ? execution.ciclos : execution.estado === 'redactado' ? Math.max(1, execution.ciclos) : 0) + (execution.estado === 'redactado' ? 0 : 1);

      const instruccionesAuditor = lastAuditRow
        ? [
            ...lastAuditRow.instrucciones_correccion,
            ...lastAuditRow.objeciones_fuertes.map((o) => `Responder objeción fuerte: ${o}`),
            ...lastAuditRow.problemas.map((p) => `${p.fragmento}: ${p.motivo}`),
          ]
        : [];

      const step = await runSingleRedactorAuditorCycle(
        {
          execution,
          controles: snapshot.controles,
          notasHumanas,
          ciclo: Math.min(MAX_CORRECTION_CYCLES, nextCiclo),
          draftVersion: snapshot.borradores.length + 1,
          borradorPrevio: lastDraftRow
            ? {
                formato: lastDraftRow.formato,
                titulo: lastDraftRow.titulo,
                bajada: lastDraftRow.bajada,
                parrafos: lastDraftRow.parrafos,
              }
            : null,
          instruccionesAuditor,
          aperturasPrevias,
        },
        deps,
        quotaWarnings,
      );

      if (step.pausedRol) {
        execution = await deps.repo.updateExecution(execution.id, {
          estado: step.terminalState ?? execution.estado,
          etapa: step.etapa,
          ciclos: step.ciclo,
          tokens_por_clave: step.tokens,
          pausa_clave_rol: step.pausedRol,
          pausa_motivo: step.pausedReason,
          motivo_cierre: step.motivo,
        });
        return { ok: false, paused: true, execution, warnings: [], quotaWarnings, error: step.pausedReason ?? undefined };
      }

      if (step.terminalState) {
        execution = await deps.repo.updateExecution(execution.id, {
          estado: step.terminalState,
          etapa: step.etapa,
          ciclos: step.ciclo,
          tokens_por_clave: step.tokens,
          motivo_cierre: step.motivo,
          pausa_clave_rol: null,
          pausa_motivo: null,
        });
        return { ok: true, execution, warnings: [], quotaWarnings };
      }

      execution = (await deps.repo.getExecutionFull(execution.id))?.execution ?? execution;
      return { ok: true, execution, warnings: [], quotaWarnings };
    }

    return { ok: true, execution, warnings: [], quotaWarnings };
  } catch (err) {
    if (err instanceof PipelineKeyExhaustedError) {
      execution = await deps.repo.updateExecution(execution.id, {
        pausa_clave_rol: err.rol,
        pausa_motivo: err.reason,
        motivo_cierre: err.message,
      });
      return { ok: false, paused: true, execution, warnings: [], quotaWarnings, error: err.message };
    }
    const pausedRol = inferStageRole(execution.estado);
    const msg = err instanceof Error ? err.message : 'pipeline_step_error';
    execution = await deps.repo.updateExecution(execution.id, {
      pausa_clave_rol: pausedRol,
      pausa_motivo: `${msg}. Podés reanudar desde esta etapa sin perder lo avanzado.`,
      errores: [...execution.errores, msg],
    });
    return { ok: false, paused: true, execution, warnings: [], quotaWarnings, error: msg };
  }
}

/** Modo híbrido: ejecuta solo Etapa 0 (preflight) y guarda el encargo en cola para Antigravity (0 llamadas a Gemini). */
export async function enqueuePipelineTopic(
  rawInput: unknown,
  deps: PipelineRunDeps,
): Promise<PipelineExecutionOutcome> {
  const quotaWarnings: PipelineQuotaWarning[] = [];
  const recentOutlets = await deps.repo.listRecentPublishedOutlets(30);
  const { input, preflight } = await runEtapa0Preflight(rawInput, {
    recentOutlets,
    findCachedByUrlHash: (hash) => deps.repo.findCachedByUrlHash(hash),
    fetcher: deps.fetcher,
    skipDnsLookup: deps.skipDnsLookup,
    env: deps.env,
    now: deps.now,
  });

  if (!preflight.ok || !input || !preflight.curatedOutlet) {
    return {
      ok: false,
      execution: null,
      preflight,
      warnings: preflight.warnings,
      quotaWarnings,
      error: preflight.errors.join(' ') || 'Preflight fallido.',
    };
  }

  const initialState: EstadoPipeline =
    input.estado_inicial ?? (input.origen === 'radar_diario' ? 'candidata' : 'tema_cargado');

  const hybridEncuadre: Record<string, unknown> = {
    modo: 'antigravity_hibrido',
    origen: input.origen ?? 'manual',
    enfoque_profesional: input.enfoque_profesional ?? [],
    prioridad: input.prioridad ?? 'normal',
    ...(input.origen === 'radar_diario'
      ? { lote_fecha: input.lote_fecha ?? preflight.vistoPorSistema.slice(0, 10) }
      : {}),
    ...(input.motivo_seleccion ? { motivo_seleccion: input.motivo_seleccion } : {}),
    ...(input.fuente_primaria_ubicacion ? { fuente_primaria_ubicacion: input.fuente_primaria_ubicacion } : {}),
    ...(input.afirmaciones_iniciales.length > 0 ? { afirmaciones_iniciales: input.afirmaciones_iniciales } : {}),
  };

  if (preflight.cachedExecution) {
    const existing = await deps.repo.getExecutionFull(preflight.cachedExecution.ejecucionId);
    if (existing) {
      const canRequeueArchived = ['sin_base', 'sin_hallazgos', 'descartado', 'descartado_por_genero', 'fuente_no_localizada'].includes(
        existing.execution.estado,
      );
      if (!canRequeueArchived) {
        return {
          ok: true,
          cachedHit: true,
          execution: existing.execution,
          preflight,
          warnings: [
            ...preflight.warnings,
            `Este artículo ya está en curso o publicado (estado: ${existing.execution.estado}).`,
          ],
          quotaWarnings,
        };
      }

      const mergedObs = Array.from(
        new Set([...existing.execution.observaciones_editor, ...input.observaciones]),
      ).slice(0, 12);
      const updated = await deps.repo.updateExecution(existing.execution.id, {
        estado: initialState,
        etapa: 0,
        observaciones_editor: mergedObs,
        citas_editor: input.citas_cortas.length > 0 ? input.citas_cortas : existing.execution.citas_editor,
        fuentes_editor: input.fuentes_editor.length > 0 ? input.fuentes_editor : existing.execution.fuentes_editor,
        genero: input.genero_sugerido ?? existing.execution.genero,
        titular_pieza: input.titular_orientativo ?? existing.execution.titular_pieza,
        encuadre: { ...existing.execution.encuadre, ...hybridEncuadre },
        version_vista: input.version_vista ?? preflight.vistoPorSistema,
        puntaje_radar: input.puntaje_radar ?? existing.execution.puntaje_radar ?? null,
        hipotesis_neutral: input.hipotesis_neutral ?? existing.execution.hipotesis_neutral ?? null,
        riesgos: input.riesgos.length > 0 ? input.riesgos : (existing.execution.riesgos ?? []),
        lote_descartadas: input.descartadas_lote.length > 0 ? input.descartadas_lote : (existing.execution.lote_descartadas ?? []),
        motivo_cierre: null,
        pausa_clave_rol: null,
        pausa_motivo: null,
      });
      if (input.afirmaciones_iniciales.length > 0) {
        await deps.repo.saveAfirmaciones(updated.id, input.afirmaciones_iniciales, {
          modelo: 'radar-tarea-1',
          promptVersion: 'radar-v2',
        });
      }
      return {
        ok: true,
        execution: updated,
        preflight,
        warnings: [...preflight.warnings, 'Ejecución archivada previa reenviada a la cola de Antigravity.'],
        quotaWarnings,
      };
    }
  }

  const execution = await deps.repo.createExecution({
    slug_informe: `informe-${randomUUID()}`,
    estado: initialState,
    etapa: 0,
    ciclos: 0,
    url_pieza: input.url,
    url_canonica: preflight.canonicalUrl,
    url_hash: preflight.urlHash,
    medio: preflight.curatedOutlet.name,
    medio_slug: preflight.curatedOutlet.slug,
    publicado_segun_medio: preflight.publicadoSegunMedio,
    visto_por_sistema: preflight.vistoPorSistema,
    observaciones_editor: input.observaciones,
    citas_editor: input.citas_cortas,
    fuentes_editor: input.fuentes_editor,
    genero: input.genero_sugerido ?? null,
    titular_pieza: input.titular_orientativo ?? null,
    encuadre: hybridEncuadre,
    lectura_automatica: preflight.lecturaAutomatica,
    robots_permitido: preflight.robotsPermitido,
    tokens_por_clave: {},
    errores: [],
    motivo_cierre: null,
    pausa_clave_rol: null,
    pausa_motivo: null,
    informe_id: null,
    aprobado_por: null,
    aprobado_en: null,
    version_vista: input.version_vista ?? preflight.vistoPorSistema,
    puntaje_radar: input.puntaje_radar ?? null,
    hipotesis_neutral: input.hipotesis_neutral ?? null,
    riesgos: input.riesgos,
    lote_descartadas: input.descartadas_lote,
    derecho_a_replica: null,
    meta_descripcion: null,
  });

  if (input.afirmaciones_iniciales.length > 0) {
    await deps.repo.saveAfirmaciones(execution.id, input.afirmaciones_iniciales, {
      modelo: 'radar-tarea-1',
      promptVersion: 'radar-v2',
    });
  }

  return {
    ok: true,
    execution,
    preflight,
    warnings: preflight.warnings,
    quotaWarnings,
  };
}

/** Agrega una observación del editor a un encargo aún en cola antes de que lo procese la Tarea 2. */
export async function appendObservationToExecution(
  params: { ejecucionId: string; observacion: string },
  deps: PipelineRunDeps,
): Promise<{ ok: boolean; execution: StoredExecutionRecord | null; error?: string }> {
  const cleanObs = params.observacion.trim();
  if (cleanObs.length < 5 || cleanObs.length > 500) {
    return {
      ok: false,
      execution: null,
      error: 'La observación debe tener entre 5 y 500 caracteres.',
    };
  }
  const snapshot = await deps.repo.getExecutionFull(params.ejecucionId);
  if (!snapshot) {
    return { ok: false, execution: null, error: 'Ejecución no encontrada.' };
  }
  if (snapshot.execution.estado === 'publicado') {
    return { ok: false, execution: snapshot.execution, error: 'No se puede modificar un informe ya publicado.' };
  }
  const updatedObs = Array.from(new Set([...snapshot.execution.observaciones_editor, cleanObs])).slice(0, 12);
  const updated = await deps.repo.updateExecution(params.ejecucionId, {
    observaciones_editor: updatedObs,
  });
  return { ok: true, execution: updated };
}

/** Habilita una candidata del Radar (o recuperación) para verificación/redacción en Tarea 2 (nunca publica). */
export async function approveCandidateExecution(
  params: { ejecucionId: string; aprobadorNombre: string; nota?: string | null },
  deps: PipelineRunDeps,
): Promise<{ ok: boolean; execution: StoredExecutionRecord | null; error?: string }> {
  if (!esNombreRevisorHumano(params.aprobadorNombre)) {
    return {
      ok: false,
      execution: null,
      error: 'Ingresá nombre y apellido humano válido para aprobar la candidata.',
    };
  }
  const snapshot = await deps.repo.getExecutionFull(params.ejecucionId);
  if (!snapshot) return { ok: false, execution: null, error: 'Ejecución no encontrada.' };
  if (snapshot.execution.estado === 'publicado') {
    return { ok: false, execution: snapshot.execution, error: 'La pieza ya está publicada.' };
  }

  await deps.repo.addHumanNote(params.ejecucionId, {
    autor: params.aprobadorNombre.trim(),
    decision: 'aprobar',
    nota: params.nota?.trim() || 'Candidata aprobada para verificación documental y borrador (Tarea 2).',
  });

  const updated = await deps.repo.updateExecution(params.ejecucionId, {
    estado: 'aprobada_por_humano',
    etapa: 0,
    motivo_cierre: null,
    pausa_clave_rol: null,
    pausa_motivo: null,
  });
  return { ok: true, execution: updated };
}

/** Adjunta una URL de fuente primaria aportada por el editor cuando Tarea 2 marcó fuente_no_localizada. */
export async function provideMissingSourceUrl(
  params: {
    ejecucionId: string;
    fuenteUrl: string;
    organismo: string;
    fechaDocumento?: string;
    autor: string;
  },
  deps: PipelineRunDeps,
): Promise<{ ok: boolean; execution: StoredExecutionRecord | null; error?: string }> {
  if (!esNombreRevisorHumano(params.autor)) {
    return { ok: false, execution: null, error: 'Se requiere nombre humano válido para registrar la fuente.' };
  }
  if (!/^https:\/\//i.test(params.fuenteUrl.trim())) {
    return { ok: false, execution: null, error: 'La URL de la fuente primaria debe usar HTTPS.' };
  }
  const snapshot = await deps.repo.getExecutionFull(params.ejecucionId);
  if (!snapshot) return { ok: false, execution: null, error: 'Ejecución no encontrada.' };
  if (snapshot.execution.estado === 'publicado') {
    return { ok: false, execution: snapshot.execution, error: 'No se puede modificar un informe ya publicado.' };
  }

  const nextSources = [
    ...snapshot.execution.fuentes_editor.filter((f) => f.url !== params.fuenteUrl.trim()),
    {
      url: params.fuenteUrl.trim(),
      clase: 'fuente_primaria' as const,
      organismo: params.organismo.trim() || 'Organismo oficial',
      ...(params.fechaDocumento && /^\d{4}-\d{2}-\d{2}$/.test(params.fechaDocumento)
        ? { fecha_documento: params.fechaDocumento }
        : {}),
      revisada_por: params.autor.trim(),
    },
  ].slice(0, 6);

  await deps.repo.addHumanNote(params.ejecucionId, {
    autor: params.autor.trim(),
    decision: 'nota',
    nota: `URL primaria aportada por editor: ${params.fuenteUrl.trim()} (${params.organismo.trim() || 'Organismo oficial'}).`,
  });

  const updated = await deps.repo.updateExecution(params.ejecucionId, {
    estado: 'aprobada_por_humano',
    etapa: 0,
    fuentes_editor: nextSources,
    motivo_cierre: null,
    pausa_clave_rol: null,
    pausa_motivo: null,
  });
  return { ok: true, execution: updated };
}

/** Reenvía a la cola híbrida de Antigravity cualquier ejecución no publicada (p. ej. archivada en sin_base). */
export async function requeueExecutionToAntigravity(
  ejecucionId: string,
  deps: PipelineRunDeps,
): Promise<{ ok: boolean; execution: StoredExecutionRecord | null; error?: string }> {
  const snapshot = await deps.repo.getExecutionFull(ejecucionId);
  if (!snapshot) {
    return { ok: false, execution: null, error: 'Ejecución no encontrada.' };
  }
  if (snapshot.execution.estado === 'publicado') {
    return { ok: false, execution: snapshot.execution, error: 'Un informe ya publicado no se reencola.' };
  }
  const updated = await deps.repo.updateExecution(ejecucionId, {
    estado: 'tema_cargado',
    etapa: 0,
    pausa_clave_rol: null,
    pausa_motivo: null,
    motivo_cierre: 'En cola para investigación documental con Antigravity.',
    encuadre: {
      ...snapshot.execution.encuadre,
      modo: 'antigravity_hibrido',
    },
  });
  return { ok: true, execution: updated };
}

/** Archiva manualmente una ejecución como descartada sin publicar. */
export async function discardPipelineExecution(
  params: { ejecucionId: string; motivo?: string },
  deps: PipelineRunDeps,
): Promise<{ ok: boolean; execution: StoredExecutionRecord | null; error?: string }> {
  const snapshot = await deps.repo.getExecutionFull(params.ejecucionId);
  if (!snapshot) {
    return { ok: false, execution: null, error: 'Ejecución no encontrada.' };
  }
  if (snapshot.execution.estado === 'publicado') {
    return { ok: false, execution: snapshot.execution, error: 'No se puede descartar un informe ya publicado.' };
  }
  const updated = await deps.repo.updateExecution(params.ejecucionId, {
    estado: 'descartado',
    pausa_clave_rol: null,
    pausa_motivo: null,
    motivo_cierre: params.motivo?.trim() || 'Descartado manualmente desde /admin.',
  });
  return { ok: true, execution: updated };
}

/** Modo híbrido: guarda nota humana de rechazo y devuelve el encargo a tema_cargado para Antigravity. */
export async function returnExecutionToQueueWithNote(
  params: { ejecucionId: string; autor: string; nota: string },
  deps: PipelineRunDeps,
): Promise<PipelineExecutionOutcome> {
  if (!esNombreRevisorHumano(params.autor)) {
    return {
      ok: false,
      execution: null,
      warnings: [],
      quotaWarnings: [],
      error: 'El revisor debe firmar con nombre y apellido humano real ("Redacción El Irónico" no cuenta).',
    };
  }
  const cleanNote = params.nota.trim();
  if (cleanNote.length < 5) {
    return {
      ok: false,
      execution: null,
      warnings: [],
      quotaWarnings: [],
      error: 'Ingresá una nota de rechazo con instrucciones concretas (mínimo 5 caracteres).',
    };
  }

  const snapshot = await deps.repo.getExecutionFull(params.ejecucionId);
  if (!snapshot) {
    return { ok: false, execution: null, warnings: [], quotaWarnings: [], error: 'Ejecución no encontrada.' };
  }
  if (snapshot.execution.estado === 'publicado') {
    return {
      ok: false,
      execution: snapshot.execution,
      warnings: [],
      quotaWarnings: [],
      error: 'No se puede devolver un informe ya publicado.',
    };
  }

  await deps.repo.addHumanNote(params.ejecucionId, {
    autor: params.autor.trim(),
    decision: 'rechazar',
    nota: cleanNote,
  });

  const updated = await deps.repo.updateExecution(params.ejecucionId, {
    estado: 'tema_cargado',
    etapa: 0,
    pausa_clave_rol: null,
    pausa_motivo: null,
    motivo_cierre: 'Devuelto con notas humanas para rehacer en cola Antigravity.',
    encuadre: {
      ...snapshot.execution.encuadre,
      modo: 'antigravity_hibrido',
    },
  });

  return { ok: true, execution: updated, warnings: [], quotaWarnings: [] };
}

/** Etapa 5: Rechazo humano con nota acumulada reiniciando el ciclo desde Redactor. */
export async function rejectExecutionAndRestartRedactor(
  params: { ejecucionId: string; autor: string; nota: string },
  deps: PipelineRunDeps,
): Promise<PipelineExecutionOutcome> {
  if (!esNombreRevisorHumano(params.autor)) {
    return {
      ok: false,
      execution: null,
      warnings: [],
      quotaWarnings: [],
      error: 'El revisor debe firmar con nombre y apellido humano real ("Redacción El Irónico" no cuenta).',
    };
  }
  const cleanNote = params.nota.trim();
  if (cleanNote.length < 5) {
    return {
      ok: false,
      execution: null,
      warnings: [],
      quotaWarnings: [],
      error: 'Ingresá una nota de rechazo con instrucciones concretas (mínimo 5 caracteres).',
    };
  }

  const snapshot = await deps.repo.getExecutionFull(params.ejecucionId);
  if (!snapshot || !snapshot.controles) {
    return {
      ok: false,
      execution: snapshot?.execution ?? null,
      warnings: [],
      quotaWarnings: [],
      error: 'No se encontró la ejecución o su libro de evidencias validado.',
    };
  }

  const addedNote = await deps.repo.addHumanNote(params.ejecucionId, {
    autor: params.autor.trim(),
    decision: 'rechazar',
    nota: cleanNote,
  });

  const allHumanNotes = [...snapshot.notas_humanas.map((n) => `${n.autor}: ${n.nota}`), `${addedNote.autor}: ${addedNote.nota}`];
  const quotaWarnings: PipelineQuotaWarning[] = [];

  const loopResult = await runRedactorAuditorLoop(
    {
      execution: snapshot.execution,
      controles: snapshot.controles,
      notasHumanas: allHumanNotes,
      startingVersion: snapshot.borradores.length,
    },
    deps,
    quotaWarnings,
  );

  const updated = await deps.repo.updateExecution(params.ejecucionId, {
    estado: loopResult.finalState,
    etapa: loopResult.etapa,
    ciclos: loopResult.ciclos,
    motivo_cierre: loopResult.motivo,
    tokens_por_clave: loopResult.tokensPorClave,
    pausa_clave_rol: loopResult.pausedRol,
    pausa_motivo: loopResult.pausedReason,
  });

  return {
    ok: !loopResult.pausedRol,
    paused: Boolean(loopResult.pausedRol),
    execution: updated,
    warnings: [],
    quotaWarnings,
    ...(loopResult.pausedReason ? { error: loopResult.pausedReason } : {}),
  };
}

/** Etapa 5: Aprobación humana nominal y publicación con revalidación en caliente. */
export async function approveExecutionAndPublish(
  params: { ejecucionId: string; aprobadorNombre: string; nota?: string | null; enforceArtPublishHours?: boolean },
  deps: PipelineRunDeps,
): Promise<{ ok: boolean; execution: StoredExecutionRecord | null; publishedUrl?: string; error?: string }> {
  if (!esNombreRevisorHumano(params.aprobadorNombre)) {
    return {
      ok: false,
      execution: null,
      error: 'aprobado_por exige nombre y apellido humano válido ("Redacción El Irónico" no cuenta).',
    };
  }

  const snapshot = await deps.repo.getExecutionFull(params.ejecucionId);
  if (!snapshot) return { ok: false, execution: null, error: 'Ejecución no encontrada.' };

  const { execution, controles, borradores, auditorias } = snapshot;
  if (execution.estado !== 'pendiente_humano' && execution.estado !== 'necesita_humano') {
    return {
      ok: false,
      execution,
      error: `La ejecución en estado "${execution.estado}" no está lista para aprobación humana.`,
    };
  }

  const latestDraft = borradores[borradores.length - 1];
  const latestAudit = auditorias[auditorias.length - 1];
  if (!latestDraft || !latestAudit || latestAudit.veredicto !== 'aprobado') {
    return {
      ok: false,
      execution,
      error: 'No puede publicarse sin borrador versionado y auditoría aprobada por Etapa 4.',
    };
  }

  const hasValidLibro = Boolean(controles?.libro.some((l) => l.validado_en_codigo));
  const hasValidHallazgo = Boolean(controles?.hallazgos.some((h) => h.validado_en_codigo));
  const hasPrimaria = Boolean(controles?.fuentes.some((f) => f.clase === 'fuente_primaria' && f.http_status === 200));
  if (!hasValidLibro || !hasValidHallazgo || !hasPrimaria) {
    return {
      ok: false,
      execution,
      error: 'Faltan libro de evidencias, hallazgos validados o fuente primaria verificada.',
    };
  }

  // Protocolo Maestro Fase 12 / Protocolo Fase 7: exige ficha de aprobación completa (7 puntos bajo protocolo_maestro, 5 bajo protocolo_redaccion_profunda).
  const encuadreObj = (execution.encuadre && typeof execution.encuadre === 'object'
    ? execution.encuadre
    : {}) as Record<string, unknown>;
  const requiresFicha7 = encuadreObj.protocolo_maestro === true;
  const requiresFicha5 =
    !requiresFicha7
    && (encuadreObj.protocolo_redaccion_profunda === true || encuadreObj.ficha_aprobacion !== undefined);
  if (requiresFicha7) {
    const { FichaAprobacion7Schema } = await import('./schemas');
    const fichaCheck = FichaAprobacion7Schema.safeParse(encuadreObj.ficha_aprobacion);
    if (!fichaCheck.success) {
      return {
        ok: false,
        execution,
        error:
          'Bloqueado por Fase 12 (Protocolo Maestro): falta la ficha de aprobación de 7 puntos completa (hallazgo, 3 cifras/citas sensibles, 14 pruebas, mejor objeción, no verificado, confianza global y riesgo reputacional/legal).',
      };
    }
  } else if (requiresFicha5) {
    const { FichaAprobacionSchema } = await import('./schemas');
    const fichaCheck = FichaAprobacionSchema.safeParse(encuadreObj.ficha_aprobacion);
    if (!fichaCheck.success) {
      return {
        ok: false,
        execution,
        error:
          'Bloqueado por Fase 7: falta la ficha de aprobación de 5 puntos completa (hallazgo, 3 cifras/citas sensibles, pruebas, mejor objeción y lo no verificado).',
      };
    }
  }

  // Revalidación de concentración >40%, cuarentena mínima de 3 h, horario ART y cadencia diaria/separación >= 4 h.
  const recentOutlets = await deps.repo.listRecentPublishedOutlets(30);
  const { evaluatePublicationConcentration } = await import('../editorial-concentration');
  const conc = evaluatePublicationConcentration(recentOutlets, [execution.medio]);
  if (!conc.allowed) {
    return {
      ok: false,
      execution,
      error: `Bloqueado al publicar: ${execution.medio} supera el 40% de concentración en los últimos 30 días.`,
    };
  }
  const draftReadyAt =
    typeof encuadreObj.borrador_finalizado_en === 'string' && encuadreObj.borrador_finalizado_en.trim()
      ? encuadreObj.borrador_finalizado_en
      : null;
  const cadence = evaluatePublicationCadence(
    recentOutlets.map((r) => r.publishedAt),
    {
      now: (deps.now ?? (() => new Date()))(),
      ...(draftReadyAt ? { draftReadyAt } : {}),
      ...(params.enforceArtPublishHours ? { enforceArtPublishHours: true } : {}),
    },
  );
  if (!cadence.allowed) {
    return {
      ok: false,
      execution,
      error: cadence.blockedReasons.join(' '),
    };
  }

  await deps.repo.addHumanNote(params.ejecucionId, {
    autor: params.aprobadorNombre.trim(),
    decision: 'aprobar',
    nota: params.nota?.trim() || 'Aprobado y publicado desde /admin',
  });

  const slug = execution.slug_informe || `informe-${execution.id.slice(0, 8)}`;
  const pubResult = await deps.repo.publishToInformes({
    ejecucionId: execution.id,
    slug,
    aprobadorNombre: params.aprobadorNombre.trim(),
    borrador: latestDraft,
    snapshot,
    nota: params.nota,
  });

  const nowIso = (deps.now ?? (() => new Date()))().toISOString();
  const updated = await deps.repo.updateExecution(execution.id, {
    estado: 'publicado',
    etapa: 5,
    slug_informe: pubResult.slug,
    informe_id: pubResult.informeId,
    aprobado_por: params.aprobadorNombre.trim(),
    aprobado_en: nowIso,
    motivo_cierre: null,
  });

  await deps.revalidatePublicPaths?.(pubResult.slug);

  return {
    ok: true,
    execution: updated,
    publishedUrl: `/informes/${pubResult.slug}`,
  };
}
