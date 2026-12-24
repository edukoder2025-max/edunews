import { randomUUID } from 'node:crypto';
import {
  EditorialGenerationError,
  EditorialRequestBudgetError,
  generateEditorialDraft,
  validateNotasEditorInput,
  type EditorialAttemptRecorder,
  type EditorialGenerationOptions,
} from './editorial-generation';
import {
  GENERO_DEFINICIONES,
  normalizeTablaContrasteRow,
  type BorradorGenerado,
  type GeneroPeriodistico,
  type NotasEditor,
} from './editorial-schemas';
import type { Formato } from './editorial-validator';
import { GeminiConfigurationError, GeminiResponseError, getGeminiKeySlotCount, warmGeminiModelCache, type GeminiTextGenerator } from './gemini';

const MAX_BODY_BYTES = 256_000;

export interface PendingEditorialRecord {
  slug: string;
  titulo: string;
  formato: Formato;
  genero?: GeneroPeriodistico;
  bajada: string;
  analisis: string;
  notas: NotasEditor;
  estado: 'pending';
}

export interface EditorialDraftDependencies {
  generate?: (input: NotasEditor, generatorOrOptions?: GeminiTextGenerator | EditorialGenerationOptions) => ReturnType<typeof generateEditorialDraft>;
  generator?: GeminiTextGenerator;
  fetcher?: typeof fetch;
  sleeper?: (ms: number) => Promise<void>;
  recordAttempt?: EditorialAttemptRecorder;
  getRecentAperturas?: () => Promise<string[]>;
  persist: (record: PendingEditorialRecord) => Promise<{ id: string }>;
}

function json(status: number, body: unknown): Response {
  return Response.json(body, {
    status,
    headers: { 'Cache-Control': 'no-store, max-age=0', 'X-Content-Type-Options': 'nosniff' },
  });
}

function mapUnavailableError(error: unknown): { status: number; body: Record<string, string> } {
  if (error instanceof GeminiConfigurationError) {
    return {
      status: 503,
      body: {
        error: 'editorial_draft_generation_unavailable',
        detail: 'Falta configuración activa del proveedor para generar borradores en este entorno.',
      },
    };
  }
  if (error instanceof EditorialRequestBudgetError) {
    return {
      status: 429,
      body: {
        error: 'editorial_request_budget_exceeded',
        detail: 'Se alcanzó el límite de 4 solicitudes HTTP para este borrador sin poder completarlo.',
      },
    };
  }
  const message = error instanceof Error ? error.message : '';
  const name = error instanceof Error ? error.name : '';
  const httpMatch = /Gemini returned HTTP (\d{3})/.exec(message);
  if (httpMatch) {
    const upstreamStatus = Number(httpMatch[1]);
    const modelNoteMatch = /\(modelos? ([^)]+)\)(?:: (.+))?$/.exec(message);
    const modelNote = modelNoteMatch?.[1] ? ` (modelos: ${modelNoteMatch[1]})` : '';
    const reasonNote = modelNoteMatch?.[2]?.trim() ? ` [${modelNoteMatch[2].trim().slice(0, 90)}]` : '';
    if (upstreamStatus === 429) {
      return {
        status: 429,
        body: {
          error: 'gemini_rate_limited',
          detail: `Gemini alcanzó su límite temporal de peticiones o cuota (HTTP 429)${modelNote}${reasonNote}. Esperá 30–60 s y reintentá.`,
        },
      };
    }
    if (upstreamStatus === 408 || upstreamStatus >= 500) {
      return {
        status: 503,
        body: {
          error: 'gemini_temporarily_unavailable',
          detail: `El servicio de Gemini devolvió HTTP ${upstreamStatus}${modelNote}${reasonNote} (saturación temporal). Reintentá en unos segundos.`,
        },
      };
    }
    return {
      status: 502,
      body: {
        error: 'gemini_upstream_rejected',
        detail: `Gemini rechazó la solicitud con HTTP ${upstreamStatus}${modelNote}${reasonNote}.`,
      },
    };
  }
  if (name === 'TimeoutError' || name === 'AbortError' || /timeout|aborted/i.test(message)) {
    return {
      status: 504,
      body: {
        error: 'gemini_timeout',
        detail: 'Gemini excedió el tiempo máximo de respuesta (26 s). Reintentá o reducí observaciones.',
      },
    };
  }
  if (error instanceof GeminiResponseError) {
    return {
      status: 502,
      body: {
        error: 'gemini_invalid_response',
        detail: message.replace(/[^a-zA-Z0-9 _.:-]/g, '').slice(0, 120) || 'Respuesta vacía o inválida del modelo.',
      },
    };
  }
  if (message === 'editorial_draft_persistence_failed' || message === 'editorial_usage_record_failed') {
    return {
      status: 503,
      body: {
        error: 'editorial_persistence_failed',
        detail: 'No se pudo completar el guardado o registro de uso en Supabase.',
      },
    };
  }
  const safeCode = error instanceof Error
    ? `${name}:${message.replace(/[^a-zA-Z0-9 _.:-]/g, '').slice(0, 80)}`
    : 'unknown_error';
  return {
    status: 503,
    body: {
      error: 'editorial_draft_generation_unavailable',
      detail: safeCode,
    },
  };
}

async function readJson(request: Request): Promise<unknown> {
  if (Number(request.headers.get('content-length') ?? 0) > MAX_BODY_BYTES) throw new Error('request_too_large');
  const reader = request.body?.getReader();
  if (!reader) throw new Error('invalid_json');
  const chunks: Uint8Array[] = [];
  let total = 0;
  while (true) {
    const { done, value } = await reader.read();
    if (done) break;
    total += value.byteLength;
    if (total > MAX_BODY_BYTES) {
      await reader.cancel();
      throw new Error('request_too_large');
    }
    chunks.push(value);
  }
  const bytes = new Uint8Array(total);
  let offset = 0;
  for (const chunk of chunks) {
    bytes.set(chunk, offset);
    offset += chunk.byteLength;
  }
  return JSON.parse(new TextDecoder().decode(bytes));
}

function buildAnalisisPayload(borrador: BorradorGenerado, notas: NotasEditor): string {
  const genero = notas.genero ?? borrador.genero;
  const def = genero ? GENERO_DEFINICIONES[genero] : null;
  const dataSources = notas.fuentes.map((f, index) => ({
    id: `fuente-${index + 1}`,
    outlet: f.organismo_o_medio,
    source_url: f.url,
    clase: f.clase,
    titulo_corto: f.titulo_corto,
    fecha_documento: f.fecha_documento,
    revisada_por: f.revisada_por,
    revisada_en: f.revisada_en,
  }));

  return JSON.stringify(
    {
      formato: borrador.formato,
      ...(genero ? { genero } : {}),
      genero_pieza: notas.genero_pieza,
      titulo: borrador.titulo,
      bajada: borrador.bajada,
      parrafos: borrador.parrafos,
      ...(Array.isArray(borrador.tabla_contraste) && borrador.tabla_contraste.length > 0
        ? {
            tabla_contraste: borrador.tabla_contraste
              .map((row) => normalizeTablaContrasteRow(row))
              .filter((row): row is NonNullable<typeof row> => row !== null),
          }
        : {}),
      ...(def
        ? {
            criterios_aplicados: borrador.criterios_aplicados ?? def.criteriosAplicadosDefault,
            criterios_excluidos: borrador.criterios_excluidos ?? def.criteriosExcluidosDefault,
          }
        : {}),
      report_text: borrador.parrafos.join('\n\n'),
      comparison_text: '',
      editor: notas.editor,
      notas_editor: {
        ...(genero ? { genero } : {}),
        genero_pieza: notas.genero_pieza,
        lectura_completa: notas.lectura_completa ?? true,
        ...(notas.titular_analizado ? { titular_analizado: notas.titular_analizado } : {}),
        ...(notas.actores_clave && notas.actores_clave.length > 0 ? { actores_clave: notas.actores_clave } : {}),
        personas_verificadas: notas.personas_verificadas ?? [],
        observaciones: notas.observaciones,
        que_falta: notas.que_falta,
      },
      criticas: notas.criticas,
      fuentes: notas.fuentes,
      citas: notas.citas,
      cifras: notas.cifras,
      data_sources: dataSources,
      figures: notas.cifras,
      quotes: notas.citas,
      cited_headlines: [],
      changes: [],
      outlet_contributions: [],
      accusations: [],
    },
    null,
    2,
  );
}

/** Manual, admin-authenticated bridge from verified editor notes & genre classification to a pending draft. */
export async function handleEditorialDraftGeneration(
  request: Request,
  adminEmail: string | null,
  env: { EDITORIAL_GENERATION_ENABLED?: string; VERCEL_ENV?: string },
  dependencies: EditorialDraftDependencies,
): Promise<Response> {
  if (!adminEmail) return json(401, { error: 'admin_authentication_required' });
  if (request.method !== 'POST') return json(405, { error: 'method_not_allowed' });
  if (!/^application\/json(?:\s*;|$)/i.test(request.headers.get('content-type') ?? '')) {
    return json(415, { error: 'json_content_type_required' });
  }
  const allowedEnv = env.VERCEL_ENV === 'preview' || env.VERCEL_ENV === 'production';
  if (!allowedEnv || env.EDITORIAL_GENERATION_ENABLED !== 'true') {
    return json(404, { error: 'preview_generation_disabled' });
  }

  let raw: unknown;
  try {
    raw = await readJson(request);
  } catch (error) {
    const large = error instanceof Error && error.message === 'request_too_large';
    return json(large ? 413 : 400, { error: large ? 'request_too_large' : 'invalid_json' });
  }

  let requestedKeySlot: number | undefined;
  let notasInput: unknown = raw;
  if (raw && typeof raw === 'object' && !Array.isArray(raw) && 'keySlot' in raw) {
    const candidate = (raw as { keySlot?: unknown }).keySlot;
    if (candidate !== undefined) {
      if (typeof candidate !== 'number' || !Number.isInteger(candidate) || candidate < 0) {
        return json(400, { error: 'invalid_key_slot' });
      }
      requestedKeySlot = candidate;
    }
    const cleanCopy = { ...(raw as Record<string, unknown>) };
    delete cleanCopy.keySlot;
    notasInput = cleanCopy;
  }

  let notas: NotasEditor;
  try {
    notas = validateNotasEditorInput(notasInput, { requireGenre: true });
  } catch (error) {
    if (error instanceof EditorialGenerationError) {
      return json(400, { error: error.message, detalles: error.validationErrors ?? [] });
    }
    return json(400, { error: 'invalid_editor_notes', detalles: [] });
  }

  const totalKeySlots = dependencies.generator ? 1 : getGeminiKeySlotCount('GENERADORA');
  if (requestedKeySlot !== undefined && totalKeySlots > 0 && requestedKeySlot >= totalKeySlots) {
    return json(400, { error: 'invalid_key_slot', totalKeySlots });
  }

  try {
    const shouldWarmCache = !dependencies.generator && !dependencies.fetcher;
    const [aperturasPrevias] = await Promise.all([
      dependencies.getRecentAperturas?.() ?? Promise.resolve([]),
      shouldWarmCache ? warmGeminiModelCache('GENERADORA') : Promise.resolve([]),
    ]);
    const isSteppedSlot = requestedKeySlot !== undefined;
    const isLastSlot = requestedKeySlot !== undefined && requestedKeySlot >= Math.max(0, totalKeySlots - 1);
    const generationOptions: EditorialGenerationOptions = dependencies.generator
      ? { generator: dependencies.generator, aperturasPrevias }
      : {
          fetcher: dependencies.fetcher,
          sleeper: dependencies.sleeper,
          recordAttempt: dependencies.recordAttempt,
          aperturasPrevias,
          model: isSteppedSlot ? 'gemini-2.5-flash' : undefined,
          keySlot: requestedKeySlot,
          generadoraMaxAttempts: isSteppedSlot ? (isLastSlot ? 2 : 1) : undefined,
        };

    const generated = await (dependencies.generate ?? generateEditorialDraft)(notas, generationOptions);
    if (
      generated.state !== 'pending'
      || generated.publication !== 'disabled'
      || generated.persistence !== 'none'
      || !generated.validation.ok
    ) {
      return json(422, {
        error: 'borrador_invalido',
        errores: generated.validation.errores,
        metricas: generated.validation.metricas,
        review_required: true,
        persisted: false,
      });
    }

    const { borrador } = generated;
    const record: PendingEditorialRecord = {
      slug: `revision-${randomUUID()}`,
      titulo: borrador.titulo,
      formato: borrador.formato,
      genero: notas.genero ?? borrador.genero,
      bajada: borrador.bajada,
      analisis: buildAnalisisPayload(borrador, notas),
      notas,
      estado: 'pending',
    };

    const saved = await dependencies.persist(record);
    return json(201, {
      id: saved.id,
      title: record.titulo,
      formato: record.formato,
      genero: record.genero ?? null,
      state: 'pending',
      review_required: true,
      publication: 'disabled',
      persistence: 'supabase',
      metricas: generated.validation.metricas,
      advertencias: generated.validation.advertencias,
      intentos_validacion: generated.intentosValidacion,
      ...(totalKeySlots > 0 ? { keySlotUsed: requestedKeySlot ?? 0, totalKeySlots } : {}),
    });
  } catch (error) {
    if (error instanceof EditorialGenerationError) {
      console.error('[editorial-generate] rejected:', error.message);
      return json(422, {
        error: error.message,
        errores: error.validationErrors ?? [],
        ...(error.metricas ? { metricas: error.metricas } : {}),
        review_required: true,
        persisted: false,
      });
    }
    const safeCode = error instanceof Error
      ? `${error.name}:${error.message.replace(/[^a-zA-Z0-9 _.:-]/g, '').slice(0, 80)}`
      : 'unknown_error';
    console.error('[editorial-generate] unavailable:', safeCode);
    const mapped = mapUnavailableError(error);
    const retryableUpstreamCodes = new Set([
      'gemini_temporarily_unavailable',
      'gemini_rate_limited',
      'gemini_timeout',
      'gemini_upstream_rejected',
      'gemini_invalid_response',
    ]);
    const hasNextSlot = (
      requestedKeySlot !== undefined
      && requestedKeySlot + 1 < totalKeySlots
      && retryableUpstreamCodes.has(mapped.body.error ?? '')
    );
    return json(mapped.status, {
      ...mapped.body,
      ...(requestedKeySlot !== undefined
        ? {
            failedKeySlot: requestedKeySlot,
            nextKeySlot: hasNextSlot ? requestedKeySlot + 1 : null,
            totalKeySlots,
            retryNextKey: hasNextSlot,
            modelTried: 'gemini-2.5-flash',
          }
        : {}),
    });
  }
}
