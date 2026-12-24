import { randomUUID } from 'node:crypto';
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
    clase: 'fuente_primaria' | 'cobertura_analizada' | 'contexto';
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
  const { execution, controles, notasHumanas } = params;
  const tokens = { ...execution.tokens_por_clave };
  const addTokens = (rol: PipelineRol, amount: number) => {
    tokens[rol] = (tokens[rol] ?? 0) + amount;
  };
  const stageDeps = {
    ejecucionId: execution.id,
    env: deps.env,
    fetcher: deps.fetcher,
    sleeper: deps.sleeper,
    ledger: deps.repo,
    invokeRole: deps.invokeRole,
    onQuotaWarning: (w: PipelineQuotaWarning) => quotaWarnings.push(w),
  };

  const aperturasPrevias = await deps.repo.listRecentAperturas(30);
  let lastDraft: RedactorDraft | null = null;
  let lastVersion = params.startingVersion;
  let instruccionesAuditor: string[] = [];

  for (let ciclo = 1; ciclo <= MAX_CORRECTION_CYCLES; ciclo += 1) {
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
          instruccionesAuditor,
          borradorPrevio: lastDraft,
          aperturasPrevias,
        },
        stageDeps,
      );
    } catch (err) {
      if (err instanceof PipelineKeyExhaustedError) {
        return {
          finalState: execution.estado,
          etapa: 3,
          ciclos: ciclo,
          motivo: err.message,
          tokensPorClave: tokens,
          pausedRol: err.rol,
          pausedReason: err.reason,
        };
      }
      throw err;
    }

    addTokens('REDACTOR', redactorRes.tokensTotal);

    if (redactorRes.notasInsuficientes) {
      return {
        finalState: 'sin_base',
        etapa: 3,
        ciclos: ciclo,
        motivo: 'Redactor devolvió notas_insuficientes; no se guarda como informe.',
        tokensPorClave: tokens,
        pausedRol: null,
        pausedReason: null,
      };
    }

    if (!redactorRes.borrador) {
      instruccionesAuditor = redactorRes.validationErrors;
      if (ciclo === MAX_CORRECTION_CYCLES) {
        return {
          finalState: 'necesita_humano',
          etapa: 3,
          ciclos: ciclo,
          motivo: `Redactor no logró superar el validador tras ${MAX_CORRECTION_CYCLES} ciclos (${redactorRes.validationErrors.join('; ')}).`,
          tokensPorClave: tokens,
          pausedRol: null,
          pausedReason: null,
        };
      }
      continue;
    }

    lastVersion += 1;
    lastDraft = redactorRes.borrador;
    const savedDraft = await deps.repo.saveBorradorVersion(execution.id, lastVersion, redactorRes.borrador, {
      modelo: redactorRes.modelo,
      promptVersion: redactorRes.promptVersion,
    });
    await deps.repo.updateExecution(execution.id, {
      estado: 'redactado',
      etapa: 3,
      ciclos: ciclo,
      tokens_por_clave: tokens,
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
          finalState: 'redactado',
          etapa: 4,
          ciclos: ciclo,
          motivo: err.message,
          tokensPorClave: tokens,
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
        finalState: 'descartado',
        etapa: 4,
        ciclos: ciclo,
        motivo: `Descartado por la Auditora por datos o citas no respaldadas en el libro: ${auditorRes.auditor.resumen_para_dueno}`,
        tokensPorClave: tokens,
        pausedRol: null,
        pausedReason: null,
      };
    }

    if (auditorRes.decision.effectiveVerdict === 'aprobado') {
      return {
        finalState: 'pendiente_humano',
        etapa: 5,
        ciclos: ciclo,
        motivo: null,
        tokensPorClave: tokens,
        pausedRol: null,
        pausedReason: null,
      };
    }

    await deps.repo.updateExecution(execution.id, {
      estado: 'auditado',
      etapa: 4,
      ciclos: ciclo,
      tokens_por_clave: tokens,
    });

    instruccionesAuditor = [
      ...auditorRes.auditor.instrucciones_correccion,
      ...auditorRes.auditor.objeciones_fuertes.map((o) => `Responder objeción fuerte: ${o}`),
      ...auditorRes.auditor.problemas.map((p) => `${p.fragmento}: ${p.motivo}`),
    ];

    if (ciclo === MAX_CORRECTION_CYCLES) {
      return {
        finalState: 'necesita_humano',
        etapa: 4,
        ciclos: ciclo,
        motivo: `La Auditora no aprobó en ${MAX_CORRECTION_CYCLES} ciclos (${auditorRes.auditor.resumen_para_dueno}).`,
        tokensPorClave: tokens,
        pausedRol: null,
        pausedReason: null,
      };
    }
  }

  return {
    finalState: 'necesita_humano',
    etapa: 4,
    ciclos: MAX_CORRECTION_CYCLES,
    motivo: 'Ciclo agotado sin convergencia.',
    tokensPorClave: tokens,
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
        encuadre: e1.analista.encuadre,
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
      encuadre: e1.analista.encuadre,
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
  params: { ejecucionId: string; aprobadorNombre: string; nota?: string | null },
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

  // Revalidación de concentración >40% en el momento exacto de publicar.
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
