import { z } from 'zod';
import { validarBorrador } from '../editorial-validator';
import { ejecutarControlesPostVerificacion, type ControlesResult } from './controles';
import {
  buildDraftValidationNotas,
  evaluateAuditorDecision,
  passesAnalistaGenreGate,
  PROMPT_VERSIONS,
} from './etapas';
import type {
  FullExecutionSnapshot,
  PipelineRunDeps,
  StoredExecutionRecord,
} from './orchestrator';
import {
  AnalistaAfirmacionSchema,
  AuditorOutputSchema,
  CapturaPiezaSchema,
  CondicionesParadaSchema,
  FichaAprobacion7Schema,
  FichaAprobacionSchema,
  HipotesisRivalSchema,
  ManifiestoOracionSchema,
  PipelineGeneroSchema,
  PruebasRobustez14Schema,
  PruebasRobustezSchema,
  PruebaSimetriaSchema,
  RedactorDraftSchema,
  ReplicacionCiegaSchema,
  RevisionesCuatroLentesSchema,
  ScriptVerificacionSchema,
  TablaContrasteCortaRowSchema,
  TesisFalsableSchema,
  VerificadorOutputSchema,
  type EstadoPipeline,
} from './schemas';

export const WorkerSubmitPayloadSchema = z.object({
  ejecucionId: z.string().min(4).max(80),
  genero: PipelineGeneroSchema,
  titular_pieza: z.string().trim().min(3).max(300),
  titular_hash: z.string().trim().regex(/^[a-f0-9]{64}$/i, 'titular_hash debe ser SHA-256 hex de 64 caracteres').optional(),
  version_vista: z.string().trim().min(10).max(40).optional(),
  criterio_medio_explicito: z.boolean().optional(),
  protocolo_redaccion_profunda: z.boolean().optional(),
  protocolo_maestro: z.boolean().optional(),
  captura_pieza: CapturaPiezaSchema.optional(),
  afirmaciones: z.array(AnalistaAfirmacionSchema).max(12),
  encuadre: z
    .object({
      voces: z.array(z.string().trim()).max(12).optional().default([]),
      lenguaje_cargado: z.array(z.string().trim()).max(12).optional().default([]),
      omisiones_sospechadas: z.array(z.string().trim()).max(12).optional().default([]),
    })
    .optional()
    .default({ voces: [], lenguaje_cargado: [], omisiones_sospechadas: [] }),
  verificacion: VerificadorOutputSchema,
  pruebas_robustez: PruebasRobustezSchema.optional(),
  replicacion_ciega: ReplicacionCiegaSchema.optional(),
  hipotesis_rivales: z.array(HipotesisRivalSchema).max(15).optional(),
  prueba_simetria: PruebaSimetriaSchema.optional(),
  tesis_falsable: TesisFalsableSchema.optional(),
  revisiones_cuatro_lentes: RevisionesCuatroLentesSchema.optional(),
  scripts_verificacion: z.array(ScriptVerificacionSchema).max(15).optional(),
  condiciones_parada: CondicionesParadaSchema.optional(),
  manifiesto_oraciones: z.array(ManifiestoOracionSchema).max(50).optional(),
  tabla_contraste: z.array(TablaContrasteCortaRowSchema).max(12).optional(),
  ficha_aprobacion: FichaAprobacionSchema.optional(),
  borrador: RedactorDraftSchema.optional(),
  auditoria: AuditorOutputSchema.optional(),
  modelo_worker: z.string().trim().min(2).max(80).optional().default('antigravity-worker'),
  prompt_version: z.string().trim().min(2).max(60).optional().default('hibrido-v1'),
});

export type WorkerSubmitPayload = z.infer<typeof WorkerSubmitPayloadSchema>;

export interface WorkerSubmitOutcome {
  ok: boolean;
  dryRun: boolean;
  outcomeState: EstadoPipeline | null;
  execution: StoredExecutionRecord | null;
  controles?: ControlesResult;
  errors: string[];
  warnings: string[];
}

/**
 * Valida y aplica el resultado preparado por Antigravity sobre una ejecución en cola (`tema_cargado`),
 * aplicando los mismos controles deterministas, validador editorial y umbrales de Auditora (>= 8)
 * que el pipeline en la nube, sin depender de llamadas HTTP a Gemini desde Vercel.
 */
export async function validateAndApplyWorkerResult(
  rawPayload: unknown,
  deps: Pick<PipelineRunDeps, 'repo' | 'fetcher' | 'skipDnsLookup' | 'now'> & { dryRun?: boolean },
): Promise<WorkerSubmitOutcome> {
  const dryRun = deps.dryRun === true;
  const parsed = WorkerSubmitPayloadSchema.safeParse(rawPayload);
  if (!parsed.success) {
    return {
      ok: false,
      dryRun,
      outcomeState: null,
      execution: null,
      errors: parsed.error.issues.map((i) => `${i.path.join('.') || 'raíz'}: ${i.message}`),
      warnings: [],
    };
  }

  const payload = parsed.data;
  const snapshot: FullExecutionSnapshot | null = await deps.repo.getExecutionFull(payload.ejecucionId);
  if (!snapshot) {
    return {
      ok: false,
      dryRun,
      outcomeState: null,
      execution: null,
      errors: [`No se encontró la ejecución ${payload.ejecucionId}.`],
      warnings: [],
    };
  }

  const ex = snapshot.execution;
  if (ex.estado === 'publicado') {
    return {
      ok: false,
      dryRun,
      outcomeState: 'publicado',
      execution: ex,
      errors: ['La ejecución ya se encuentra publicada y no puede sobrescribirse.'],
      warnings: [],
    };
  }
  if (ex.estado === 'candidata' && !dryRun) {
    return {
      ok: false,
      dryRun: false,
      outcomeState: 'candidata',
      execution: ex,
      errors: [
        'La pieza sigue en estado "candidata" pendiente de aprobación humana en /admin. Aprobala a "aprobada_por_humano" antes de pasar a borrador.',
      ],
      warnings: [],
    };
  }

  const mergedEncuadre: Record<string, unknown> = {
    ...ex.encuadre,
    modo: 'antigravity_hibrido',
    voces: payload.encuadre.voces,
    lenguaje_cargado: payload.encuadre.lenguaje_cargado,
    omisiones_sospechadas: payload.encuadre.omisiones_sospechadas,
    ...(payload.titular_hash ? { titular_hash: payload.titular_hash } : {}),
    ...(payload.version_vista ? { version_vista: payload.version_vista } : {}),
    ...(typeof payload.criterio_medio_explicito === 'boolean'
      ? { criterio_medio_explicito: payload.criterio_medio_explicito }
      : {}),
    ...(typeof payload.protocolo_redaccion_profunda === 'boolean'
      ? { protocolo_redaccion_profunda: payload.protocolo_redaccion_profunda }
      : {}),
    ...(typeof payload.protocolo_maestro === 'boolean'
      ? { protocolo_maestro: payload.protocolo_maestro }
      : {}),
    ...(payload.captura_pieza ? { captura_pieza: payload.captura_pieza } : {}),
    ...(payload.pruebas_robustez ? { pruebas_robustez: payload.pruebas_robustez } : {}),
    ...(payload.replicacion_ciega ? { replicacion_ciega: payload.replicacion_ciega } : {}),
    ...(payload.hipotesis_rivales ? { hipotesis_rivales: payload.hipotesis_rivales } : {}),
    ...(payload.prueba_simetria ? { prueba_simetria: payload.prueba_simetria } : {}),
    ...(payload.tesis_falsable ? { tesis_falsable: payload.tesis_falsable } : {}),
    ...(payload.revisiones_cuatro_lentes ? { revisiones_cuatro_lentes: payload.revisiones_cuatro_lentes } : {}),
    ...(payload.scripts_verificacion ? { scripts_verificacion: payload.scripts_verificacion } : {}),
    ...(payload.condiciones_parada ? { condiciones_parada: payload.condiciones_parada } : {}),
    ...(payload.manifiesto_oraciones ? { manifiesto_oraciones: payload.manifiesto_oraciones } : {}),
    ...(payload.tabla_contraste ? { tabla_contraste: payload.tabla_contraste } : {}),
    ...(payload.ficha_aprobacion ? { ficha_aprobacion: payload.ficha_aprobacion } : {}),
  };

  // Fase 15 (Protocolo Maestro): Condiciones de parada -> detente y pasa a necesita_humano.
  if (payload.condiciones_parada?.activada) {
    const motivo = `Condición de parada activada (Fase 15): ${payload.condiciones_parada.motivos.join(' · ') || 'Requiere decisión humana antes de continuar.'}`;
    if (dryRun) {
      return { ok: true, dryRun: true, outcomeState: 'necesita_humano', execution: ex, errors: [], warnings: [motivo] };
    }
    const updated = await deps.repo.updateExecution(ex.id, {
      estado: 'necesita_humano',
      genero: payload.genero,
      titular_pieza: payload.titular_pieza,
      encuadre: mergedEncuadre,
      motivo_cierre: motivo,
      pausa_clave_rol: null,
      pausa_motivo: motivo,
    });
    return { ok: true, dryRun: false, outcomeState: 'necesita_humano', execution: updated, errors: [], warnings: [motivo] };
  }

  // Regla de género estricta idéntica a Etapa 1.
  const syntheticAnalista = {
    genero: payload.genero,
    titular_pieza: payload.titular_pieza,
    afirmaciones: payload.afirmaciones,
    encuadre: payload.encuadre,
    fuentes_primarias_candidatas: payload.verificacion.fuentes
      .filter((f) => f.clase === 'fuente_primaria')
      .map((f) => ({ descripcion: f.organismo, organismo: f.organismo, url: f.url })),
    recomendacion: 'continuar' as const,
  };

  if (!passesAnalistaGenreGate(syntheticAnalista)) {
    const motivo = `Pieza clasificada como "${payload.genero}" sin afirmaciones verificables tipo hecho o cifra con fuente primaria.`;
    if (dryRun) {
      return { ok: true, dryRun: true, outcomeState: 'descartado_por_genero', execution: ex, errors: [], warnings: [motivo] };
    }
    await deps.repo.saveAfirmaciones(ex.id, payload.afirmaciones, {
      modelo: payload.modelo_worker,
      promptVersion: payload.prompt_version,
    });
    const updated = await deps.repo.updateExecution(ex.id, {
      estado: 'descartado_por_genero',
      etapa: 1,
      genero: payload.genero,
      titular_pieza: payload.titular_pieza,
      encuadre: mergedEncuadre,
      motivo_cierre: motivo,
      pausa_clave_rol: null,
      pausa_motivo: null,
    });
    return { ok: true, dryRun: false, outcomeState: 'descartado_por_genero', execution: updated, errors: [], warnings: [motivo] };
  }

  if (payload.verificacion.veredicto === 'fuente_no_localizada') {
    const motivo =
      'Fuente primaria original no localizada automáticamente. Requiere que el editor aporte la URL en /admin (estado fuente_no_localizada; NO archivada).';
    if (dryRun) {
      return { ok: true, dryRun: true, outcomeState: 'fuente_no_localizada', execution: ex, errors: [], warnings: [motivo] };
    }
    await deps.repo.saveAfirmaciones(ex.id, payload.afirmaciones, {
      modelo: payload.modelo_worker,
      promptVersion: payload.prompt_version,
    });
    const updated = await deps.repo.updateExecution(ex.id, {
      estado: 'fuente_no_localizada',
      etapa: 2,
      genero: payload.genero,
      titular_pieza: payload.titular_pieza,
      encuadre: mergedEncuadre,
      motivo_cierre: motivo,
      pausa_clave_rol: null,
      pausa_motivo: null,
    });
    return { ok: true, dryRun: false, outcomeState: 'fuente_no_localizada', execution: updated, errors: [], warnings: [motivo] };
  }

  const hasPrimariaDeclarada = payload.verificacion.fuentes.some((f) => f.clase === 'fuente_primaria');
  if (payload.verificacion.veredicto === 'sin_base' || !hasPrimariaDeclarada) {
    const onlyDeclarative = payload.verificacion.fuentes.some((f) => f.clase === 'fuente_declarativa');
    const motivo = onlyDeclarative
      ? 'Sin fuente primaria original contrastable: solo constan comunicados o fuentes declarativas (veredicto sin_base).'
      : 'Sin fuente primaria externa comprobable (veredicto sin_base). No se genera informe.';
    if (dryRun) {
      return { ok: true, dryRun: true, outcomeState: 'sin_base', execution: ex, errors: [], warnings: [motivo] };
    }
    await deps.repo.saveAfirmaciones(ex.id, payload.afirmaciones, {
      modelo: payload.modelo_worker,
      promptVersion: payload.prompt_version,
    });
    const updated = await deps.repo.updateExecution(ex.id, {
      estado: 'sin_base',
      etapa: 2,
      genero: payload.genero,
      titular_pieza: payload.titular_pieza,
      encuadre: mergedEncuadre,
      motivo_cierre: motivo,
      pausa_clave_rol: null,
      pausa_motivo: null,
    });
    return { ok: true, dryRun: false, outcomeState: 'sin_base', execution: updated, errors: [], warnings: [motivo] };
  }

  // Controles duros en código (HTTP 200, dominio plausible, cita literal en RAM, cifras, bloqueo a medios como primaria, cotejo textual de pieza).
  const isStrictProtocol = Boolean(payload.protocolo_maestro || payload.protocolo_redaccion_profunda);
  const controles = await ejecutarControlesPostVerificacion(payload.verificacion, {
    publicadoSegunMedio: ex.publicado_segun_medio,
    vistoPorSistema: ex.visto_por_sistema,
    urlPieza: ex.url_canonica,
    titularPieza: payload.titular_pieza,
    verificarPiezaTextualmente: isStrictProtocol,
    afirmaciones: payload.afirmaciones,
    fetcher: deps.fetcher,
    skipDnsLookup: deps.skipDnsLookup,
  });
  mergedEncuadre.documento_clave_inaccesible = controles.documentoClaveInaccesible;
  mergedEncuadre.documentos_inaccesibles = controles.documentosInaccesibles;
  mergedEncuadre.etiqueta_editorial = controles.etiquetaRecomendada;

  if (controles.sinHallazgos) {
    const motivo = controles.motivoSinHallazgos || 'Tras verificar fuentes en RAM no quedaron hallazgos válidos.';
    if (dryRun) {
      return { ok: true, dryRun: true, outcomeState: 'sin_hallazgos', execution: ex, controles, errors: [], warnings: [motivo] };
    }
    await deps.repo.saveAfirmaciones(ex.id, payload.afirmaciones, {
      modelo: payload.modelo_worker,
      promptVersion: payload.prompt_version,
    });
    await deps.repo.saveVerificationArtifacts(ex.id, controles, {
      modelo: payload.modelo_worker,
      promptVersion: payload.prompt_version,
    });
    const updated = await deps.repo.updateExecution(ex.id, {
      estado: 'sin_hallazgos',
      etapa: 2,
      genero: payload.genero,
      titular_pieza: payload.titular_pieza,
      encuadre: mergedEncuadre,
      errores: controles.erroresControl,
      motivo_cierre: motivo,
      pausa_clave_rol: null,
      pausa_motivo: null,
    });
    return { ok: true, dryRun: false, outcomeState: 'sin_hallazgos', execution: updated, controles, errors: [], warnings: [motivo] };
  }

  // Si hay hallazgos válidos, el borrador + auditoría son obligatorios y deben superar las mismas reglas estrictas.
  if (!payload.borrador || !payload.auditoria) {
    return {
      ok: false,
      dryRun,
      outcomeState: null,
      execution: ex,
      controles,
      errors: [
        'Existen hallazgos válidos tras controles.ts: se requieren borrador y auditoria completos para pasar a pendiente_humano.',
      ],
      warnings: controles.erroresControl,
    };
  }

  const notasHumanas = snapshot.notas_humanas.map((n) => `${n.autor}: ${n.nota}`);
  const valData = buildDraftValidationNotas({
    titularPieza: payload.titular_pieza,
    medioAnalizado: ex.medio,
    publicadoSegunMedio: ex.publicado_segun_medio,
    urlPieza: ex.url_canonica,
    afirmaciones: payload.afirmaciones,
    controles,
    observacionesEditor: ex.observaciones_editor,
    notasHumanasAcumuladas: notasHumanas,
  });

  const errors: string[] = [];
  if (payload.borrador.formato !== valData.formato) {
    errors.push(
      `Formato inválido: por cantidad de hallazgos/libro validado correspondía "${valData.formato}" y llegó "${payload.borrador.formato}".`,
    );
  }

  // Protocolo Maestro / Protocolo de Redacción Profunda: exige cobertura_analizada, cotejo textual, pruebas de robustez, ficha de aprobación y manifiesto Capa 1.
  const pruebasEntries = payload.pruebas_robustez ? Object.entries(payload.pruebas_robustez) : [];
  const failedPruebas = pruebasEntries
    .filter(([, item]) => item?.resultado === 'falla')
    .map(([k]) => k);
  const pruebasRobustezSuperadas =
    pruebasEntries.length === 0 ? true : failedPruebas.length === 0;

  if (isStrictProtocol) {
    const hasCoberturaEnlazada = payload.verificacion.fuentes.some(
      (f) => f.clase === 'cobertura_analizada' && (f.url === ex.url_canonica || f.url === ex.url_pieza),
    );
    if (!hasCoberturaEnlazada) {
      errors.push(
        'Regla de ficha de fuentes: no se audita una pieza sin enlazarla en verificacion.fuentes como cobertura_analizada (URL, medio, fecha y titular exacto).',
      );
    }
    const titularMismatchErr = controles.erroresControl.find((e) =>
      e.startsWith('Titular de la pieza auditada no coincide textualmente'),
    );
    if (titularMismatchErr) {
      errors.push(titularMismatchErr);
    }
    if (!payload.pruebas_robustez) {
      errors.push('Protocolo Fase 6: falta el registro completo de las pruebas de robustez (pruebas_robustez).');
    } else if (failedPruebas.length > 0) {
      errors.push(
        `Protocolo Fase 6: el hallazgo falló prueba(s) de robustez (${failedPruebas.join(', ')}); debe retirarse o reformularse antes de pasar a pendiente_humano.`,
      );
    }
    if (!payload.ficha_aprobacion) {
      errors.push('Protocolo Fase 12: falta la ficha de aprobación (ficha_aprobacion).');
    }
    if (!payload.tabla_contraste || payload.tabla_contraste.length === 0) {
      errors.push('Protocolo Fase 10: falta la tabla corta afirmación | documento | estado (tabla_contraste).');
    }
    if (!payload.manifiesto_oraciones || payload.manifiesto_oraciones.length === 0) {
      errors.push('Protocolo Fase 10 Capa 1: falta el manifiesto de oraciones con fuente y ubicación (manifiesto_oraciones).');
    }
  }

  if (payload.protocolo_maestro) {
    if (!PruebasRobustez14Schema.safeParse(payload.pruebas_robustez).success) {
      errors.push('Protocolo Maestro Fase 6: exige las 14 pruebas de robustez completas en pruebas_robustez.');
    }
    if (!FichaAprobacion7Schema.safeParse(payload.ficha_aprobacion).success) {
      errors.push(
        'Protocolo Maestro Fase 12: exige ficha de aprobación de 7 puntos completa (incluye confianza_global y riesgo_reputacional_y_legal).',
      );
    }
    if (!payload.replicacion_ciega?.ejecutada || !payload.replicacion_ciega.coincidencia_total) {
      errors.push(
        'Protocolo Maestro Fase 7a: exige replicación ciega ejecutada con coincidencia_total=true antes de avanzar.',
      );
    }
    if (!payload.hipotesis_rivales || payload.hipotesis_rivales.length < 3) {
      errors.push(
        'Protocolo Maestro Fase 7b: exige al menos 3 hipótesis rivales evaluadas con evidencia en hipotesis_rivales.',
      );
    }
    if (!payload.prueba_simetria?.aplicada) {
      errors.push('Protocolo Maestro Fase 7c: exige prueba de simetría registrada (prueba_simetria).');
    }
    if (!payload.tesis_falsable) {
      errors.push('Protocolo Maestro Fase 7d: exige tesis falsable con dato refutatorio (tesis_falsable).');
    }
  }

  if (payload.manifiesto_oraciones && payload.manifiesto_oraciones.length > 0) {
    const allowedUrls = new Set<string>([
      ex.url_canonica,
      ex.url_pieza,
      ...controles.fuentes.map((f) => f.url),
    ]);
    for (const item of payload.manifiesto_oraciones) {
      if (!allowedUrls.has(item.fuente_url)) {
        errors.push(
          `Manifiesto Capa 1: la fuente "${item.fuente_url}" no figura entre las fuentes verificadas de la ejecución.`,
        );
        break;
      }
    }
  }

  const aperturasPrevias = await deps.repo.listRecentAperturas(30);
  const draftCheck = validarBorrador(
    {
      formato: payload.borrador.formato,
      titulo: payload.borrador.titulo,
      bajada: payload.borrador.bajada,
      resumen: payload.auditoria.resumen_para_dueno,
      meta_descripcion: payload.borrador.meta_descripcion,
      parrafos: payload.borrador.parrafos,
      ...(payload.tabla_contraste ? { tabla_contraste: payload.tabla_contraste } : {}),
    },
    {
      mediosAnalizados: [ex.medio],
      evidenciasRespaldadas: valData.evidenciasRespaldadas,
      citas: valData.citasLibro,
      citasPieza: valData.citasPieza,
      exigeCitaPiezaPorAcusacion: valData.exigeCitaPiezaPorAcusacion,
      soloCitasTercerosNoAsumidas: valData.soloCitasTercerosNoAsumidas,
      hallazgoErrorComprobado: valData.hallazgoErrorComprobado,
      criterioMedioExplicito: payload.criterio_medio_explicito,
      pruebasRobustezSuperadas,
      textoNotas: valData.corpusNotas,
    },
    aperturasPrevias,
  );
  if (!draftCheck.ok) {
    errors.push(...draftCheck.errores);
  }

  const auditDecision = evaluateAuditorDecision(payload.auditoria);
  if (auditDecision.effectiveVerdict !== 'aprobado') {
    errors.push(
      'La autoevaluación de Auditoría debe tener veredicto="aprobado", todos los puntajes >= 8 y objeciones_fuertes=[] para pasar a pendiente_humano.',
    );
  }

  if (errors.length > 0) {
    return {
      ok: false,
      dryRun,
      outcomeState: null,
      execution: ex,
      controles,
      errors,
      warnings: controles.erroresControl,
    };
  }

  if (dryRun) {
    return {
      ok: true,
      dryRun: true,
      outcomeState: 'pendiente_humano',
      execution: ex,
      controles,
      errors: [],
      warnings: controles.erroresControl,
    };
  }

  const nowDate = (deps.now ?? (() => new Date()))();
  mergedEncuadre.borrador_finalizado_en = nowDate.toISOString();
  mergedEncuadre.cuarentena_vence_en = new Date(nowDate.getTime() + 3 * 3_600_000).toISOString();

  await deps.repo.saveAfirmaciones(ex.id, payload.afirmaciones, {
    modelo: payload.modelo_worker,
    promptVersion: payload.prompt_version,
  });
  await deps.repo.saveVerificationArtifacts(ex.id, controles, {
    modelo: payload.modelo_worker,
    promptVersion: payload.prompt_version,
  });

  const nextVersion = snapshot.borradores.length + 1;
  const savedDraft = await deps.repo.saveBorradorVersion(ex.id, nextVersion, payload.borrador, {
    modelo: payload.modelo_worker,
    promptVersion: `${payload.prompt_version}:${PROMPT_VERSIONS.REDACTOR}`,
  });

  const nextCycle = snapshot.auditorias.length + 1;
  await deps.repo.saveAuditoria(ex.id, savedDraft.id, nextCycle, payload.auditoria, {
    modelo: payload.modelo_worker,
    promptVersion: `${payload.prompt_version}:${PROMPT_VERSIONS.AUDITOR}`,
  });

  const highHallazgos = controles.hallazgos.filter((h) => h.validado_en_codigo && h.gravedad === 'alta');
  const derechoAReplica =
    payload.borrador.derecho_a_replica?.trim()
    || (highHallazgos.length > 0
      ? `Estimada redacción de ${ex.medio}: en relación con la pieza "${payload.titular_pieza}" (${ex.url_canonica}), detectamos diferencias entre lo publicado y el documento oficial (${highHallazgos.map((h) => h.dato_correcto).join(' · ')}). Antes de publicar nuestra revisión, invitamos a compartir aclaraciones o documentación respaldatoria para incorporar su descargo.`
      : null);

  const updated = await deps.repo.updateExecution(ex.id, {
    estado: 'pendiente_humano',
    etapa: 5,
    ciclos: nextCycle,
    genero: payload.genero,
    titular_pieza: payload.titular_pieza,
    encuadre: mergedEncuadre,
    errores: controles.erroresControl,
    derecho_a_replica: derechoAReplica,
    meta_descripcion: payload.borrador.meta_descripcion?.trim() ?? null,
    motivo_cierre: null,
    pausa_clave_rol: null,
    pausa_motivo: null,
  });

  return {
    ok: true,
    dryRun: false,
    outcomeState: 'pendiente_humano',
    execution: updated,
    controles,
    errors: [],
    warnings: controles.erroresControl,
  };
}
