import { evaluatePublicationCadence } from './editorial-cadence';
import {
  evaluatePublicationConcentration,
  type PublishedOutletWindowRecord,
} from './editorial-concentration';
import {
  BorradorSchema,
  construirTextoNotas,
  esNombreRevisorHumano,
  GeneroPiezaSchema,
  GeneroSchema,
  NotasEditorSchema,
  type NotasEditor,
} from './editorial-schemas';
import { validarBorrador } from './editorial-validator';

export interface PublishGuardDbPayload {
  informe: {
    id: string;
    titulo: string | null;
    formato: string | null;
    genero: string | null;
    genero_pieza: string | null;
    bajada: string | null;
    analisis: string | null;
  };
  notas: {
    formato: unknown;
    genero?: unknown;
    genero_pieza?: unknown;
    lectura_completa?: unknown;
    titular_analizado?: unknown;
    actores_clave?: unknown;
    personas_verificadas?: unknown;
    observaciones?: unknown;
    que_falta?: unknown;
    editor?: unknown;
  } | null;
  fuentes: Array<{
    url: unknown;
    clase: unknown;
    titulo_corto: unknown;
    organismo_o_medio: unknown;
    fecha_documento: unknown;
    revisada_por?: unknown;
    revisada_en?: unknown;
  }>;
  citas: Array<{ texto: unknown; url: unknown }>;
  cifras: Array<{
    valor: unknown;
    unidad: unknown;
    periodo: unknown;
    base_comparativa?: unknown;
    url: unknown;
  }>;
  criticas: Array<{
    que_afirma_nota: unknown;
    cita_texto: unknown;
    cita_url: unknown;
    dato_correcto: unknown;
    fuente_donde_se_comprueba: unknown;
    es_error_factual_verificable?: unknown;
    es_cita_de_tercero?: unknown;
    medio_la_hace_suya?: unknown;
    es_reparo_nomenclatura?: unknown;
    taxonomia_emisor_verificada?: unknown;
  }>;
  recentOutlets: readonly PublishedOutletWindowRecord[];
  aperturasPrevias: string[];
  now?: Date;
}

export type PublishGuardResult =
  | { ok: true; notas: NotasEditor }
  | { ok: false; validationErrors: string[] };

/**
 * Validación dura de servidor previa a la transición estado='published' (Reglas 3a–3g).
 * Compartida entre la ruta de publicación y las pruebas automáticas de regresión.
 */
export function evaluateInformeForPublication(payload: PublishGuardDbPayload): PublishGuardResult {
  const { informe, notas, fuentes, citas, cifras, criticas, recentOutlets, aperturasPrevias } = payload;

  if (!notas) {
    return { ok: false, validationErrors: ['No hay notas del editor cargadas para este informe.'] };
  }

  const generoCheck = GeneroSchema.safeParse(notas.genero ?? informe.genero);
  const generoPiezaCheck = GeneroPiezaSchema.safeParse(notas.genero_pieza ?? informe.genero_pieza);

  const notasParsed = NotasEditorSchema.safeParse({
    formato: notas.formato,
    ...(generoCheck.success ? { genero: generoCheck.data } : {}),
    ...(generoPiezaCheck.success ? { genero_pieza: generoPiezaCheck.data } : {}),
    ...(typeof notas.lectura_completa === 'boolean' ? { lectura_completa: notas.lectura_completa } : {}),
    ...(typeof notas.titular_analizado === 'string' && notas.titular_analizado.trim()
      ? { titular_analizado: notas.titular_analizado }
      : {}),
    ...(Array.isArray(notas.actores_clave) && notas.actores_clave.length > 0
      ? { actores_clave: notas.actores_clave }
      : {}),
    personas_verificadas: Array.isArray(notas.personas_verificadas) ? notas.personas_verificadas : [],
    observaciones: notas.observaciones ?? [],
    que_falta: notas.que_falta ?? '',
    criticas: criticas.map((c) => ({
      que_afirma_nota: c.que_afirma_nota,
      cita_texto: c.cita_texto,
      cita_url: c.cita_url,
      dato_correcto: c.dato_correcto,
      fuente_donde_se_comprueba: c.fuente_donde_se_comprueba,
      es_error_factual_verificable: Boolean(c.es_error_factual_verificable),
      es_cita_de_tercero: Boolean(c.es_cita_de_tercero),
      medio_la_hace_suya: Boolean(c.medio_la_hace_suya),
      es_reparo_nomenclatura: Boolean(c.es_reparo_nomenclatura),
      taxonomia_emisor_verificada: Boolean(c.taxonomia_emisor_verificada),
    })),
    editor: notas.editor ?? '',
    fuentes: fuentes.map((f) => ({
      url: f.url,
      clase: f.clase,
      titulo_corto: f.titulo_corto,
      organismo_o_medio: f.organismo_o_medio,
      fecha_documento: f.fecha_documento ? String(f.fecha_documento).slice(0, 10) : '',
      revisada_por: f.revisada_por ?? null,
      revisada_en: f.revisada_en ?? null,
    })),
    citas: citas.map((c) => ({ texto: c.texto, url: c.url })),
    cifras: cifras.map((cf) => ({
      valor: cf.valor,
      unidad: cf.unidad,
      periodo: cf.periodo,
      base_comparativa: cf.base_comparativa ?? null,
      url: cf.url,
    })),
  });

  if (!notasParsed.success) {
    return {
      ok: false,
      validationErrors: notasParsed.error.issues.map((i) => {
        const p = i.path.join('.');
        return p ? `Notas (${p}): ${i.message}` : i.message;
      }),
    };
  }

  if (!notasParsed.data.fuentes.some((f) => f.clase === 'fuente_primaria' && esNombreRevisorHumano(f.revisada_por))) {
    return {
      ok: false,
      validationErrors: [
        'Regla 3a/3f: falta una fuente primaria con nombre humano válido en revisada_por ("Redacción El Irónico" no cuenta).',
      ],
    };
  }

  const coverageSourceEntries = notasParsed.data.fuentes.filter((f) => f.clase === 'cobertura_analizada');
  if (
    coverageSourceEntries.length === 0
    || !coverageSourceEntries.some(
      (f) =>
        Boolean(f.url?.trim())
        && Boolean(f.organismo_o_medio?.trim())
        && /^\d{4}-\d{2}-\d{2}$/.test(f.fecha_documento ?? '')
        && Boolean(f.titulo_corto?.trim()),
    )
  ) {
    return {
      ok: false,
      validationErrors: [
        'Regla de ficha de fuentes: no se audita una pieza sin enlazarla como cobertura_analizada con URL, medio, fecha (YYYY-MM-DD) y titular exacto.',
      ],
    };
  }

  const coverageOutlets = coverageSourceEntries.map((f) => f.organismo_o_medio);
  const concResult = evaluatePublicationConcentration(recentOutlets, coverageOutlets, {
    excludeId: informe.id,
    now: payload.now,
  });
  if (!concResult.allowed) {
    return {
      ok: false,
      validationErrors: concResult.blockedOutlets.map(
        (b) =>
          `Regla 3g (Concentración > 40%): ${b.medio} alcanzaría el ${Math.round(b.projectedShare * 1000) / 10}% de los informes de los últimos 30 días (${b.currentCount + 1}/${concResult.projectedTotal}). Equilibrá con otros medios antes de publicar.`,
      ),
    };
  }

  const cadence = evaluatePublicationCadence(
    recentOutlets.filter((r) => r.id !== informe.id).map((r) => r.publishedAt),
    { now: payload.now },
  );
  if (!cadence.allowed) {
    return { ok: false, validationErrors: cadence.blockedReasons };
  }

  let decodedAnalisis: {
    formato?: unknown;
    genero?: unknown;
    titulo?: unknown;
    bajada?: unknown;
    parrafos?: unknown;
    tabla_contraste?: unknown;
  } = {};
  try {
    const raw = JSON.parse(String(informe.analisis ?? '{}'));
    if (raw && typeof raw === 'object' && !Array.isArray(raw)) {
      decodedAnalisis = raw as typeof decodedAnalisis;
    }
  } catch {
    return { ok: false, validationErrors: ['El contenido almacenado del borrador no es JSON válido.'] };
  }

  const borradorParsed = BorradorSchema.safeParse({
    formato: informe.formato ?? decodedAnalisis.formato,
    ...(generoCheck.success ? { genero: generoCheck.data } : {}),
    titulo: informe.titulo ?? decodedAnalisis.titulo,
    bajada: informe.bajada ?? decodedAnalisis.bajada,
    parrafos: decodedAnalisis.parrafos,
    ...(Array.isArray(decodedAnalisis.tabla_contraste) ? { tabla_contraste: decodedAnalisis.tabla_contraste } : {}),
  });
  if (!borradorParsed.success) {
    return {
      ok: false,
      validationErrors: borradorParsed.error.issues.map((i) => {
        const p = i.path.join('.');
        return p ? `Borrador (${p}): ${i.message}` : i.message;
      }),
    };
  }

  const resultado = validarBorrador(
    {
      formato: borradorParsed.data.formato,
      genero: notasParsed.data.genero,
      titulo: borradorParsed.data.titulo,
      bajada: borradorParsed.data.bajada,
      parrafos: borradorParsed.data.parrafos,
      tabla_contraste: borradorParsed.data.tabla_contraste,
    },
    {
      genero: notasParsed.data.genero,
      actoresClave: notasParsed.data.actores_clave,
      mediosAnalizados: notasParsed.data.fuentes
        .filter((f) => f.clase === 'cobertura_analizada')
        .map((f) => f.organismo_o_medio),
      evidenciasRespaldadas: [
        ...notasParsed.data.fuentes
          .filter((f) => f.clase === 'fuente_primaria')
          .flatMap((f) => [f.organismo_o_medio, f.titulo_corto, f.url]),
        ...notasParsed.data.criticas.flatMap((c) => [c.fuente_donde_se_comprueba, c.cita_url]),
      ],
      personasVerificadas: notasParsed.data.personas_verificadas,
      citas: [
        ...notasParsed.data.citas,
        ...notasParsed.data.criticas.map((c) => ({ texto: c.cita_texto, url: c.cita_url })),
      ],
      hallazgoErrorComprobado: notasParsed.data.criticas.some((c) => c.es_error_factual_verificable),
      reparosNomenclaturaSinTaxonomia: notasParsed.data.criticas
        .filter((c) => c.es_reparo_nomenclatura && !c.taxonomia_emisor_verificada)
        .map((c) => c.que_afirma_nota),
      textoNotas: construirTextoNotas(notasParsed.data),
    },
    aperturasPrevias,
  );
  if (!resultado.ok) {
    return { ok: false, validationErrors: resultado.errores };
  }

  return { ok: true, notas: notasParsed.data };
}
