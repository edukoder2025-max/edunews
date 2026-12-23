import { z } from 'zod';

const contarPalabrasSimple = (t: string): number =>
  t.trim() === '' ? 0 : t.trim().split(/\s+/).filter(Boolean).length;

const TRACKING_PARAMS = new Set([
  'utm_source',
  'utm_medium',
  'utm_campaign',
  'utm_term',
  'utm_content',
  'utm_id',
  'fbclid',
  'gclid',
  'mc_cid',
  'mc_eid',
]);

/** Decodifica entidades XML frecuentes en feeds RSS y elimina parámetros de rastreo UTM/publicitarios. */
export function sanitizeSourceUrl(raw: string): string {
  const decoded = raw
    .trim()
    .replace(/&#0*38;|&#x0*26;|&amp;/gi, '&');
  try {
    const url = new URL(decoded);
    for (const key of Array.from(url.searchParams.keys())) {
      const lower = key.toLowerCase();
      if (lower.startsWith('utm_') || TRACKING_PARAMS.has(lower)) {
        url.searchParams.delete(key);
      }
    }
    return url.toString();
  } catch {
    return decoded;
  }
}

const httpsUrlSchema = z
  .string()
  .trim()
  .transform(sanitizeSourceUrl)
  .pipe(
    z
      .string()
      .url('La URL debe ser válida')
      .refine((u) => /^https:\/\//i.test(u), 'La URL debe usar HTTPS'),
  );

export const ClaseFuente = z.enum(['fuente_primaria', 'cobertura_analizada', 'contexto']);
export const FormatoSchema = z.enum(['informe', 'nota_breve']);
export const GeneroSchema = z.enum(['noticia_dura', 'reportaje', 'entrevista', 'opinion', 'gacetilla']);

export type GeneroPeriodistico = z.infer<typeof GeneroSchema>;

export interface DefinicionGenero {
  id: GeneroPeriodistico;
  label: string;
  senales: string;
  queAuditar: string[];
  queNoExigir: string[];
  criteriosAplicadosDefault: string[];
  criteriosExcluidosDefault: string[];
}

export const GENERO_DEFINICIONES: Record<GeneroPeriodistico, DefinicionGenero> = {
  noticia_dura: {
    id: 'noticia_dura',
    label: 'Noticia dura',
    senales: 'Relata un hecho reciente y verificable (qué, quién, cuándo, dónde). Pirámide invertida y firma Redacción o cronista sin tono personal.',
    queAuditar: [
      'Titular vs. cuerpo (exageración o clickbait)',
      'Atribución de fuentes (evitar abuso de «según trascendió»)',
      'Contraparte ante acusaciones graves nuevas',
      'Precisión de cifras, unidades y fechas',
    ],
    queNoExigir: [
      'Análisis profundo ni contexto histórico extenso si el hecho acaba de ocurrir',
    ],
    criteriosAplicadosDefault: ['encuadre_del_titular', 'atribucion_de_fuentes', 'precision_de_cifras'],
    criteriosExcluidosDefault: ['analisis_historico_extenso'],
  },
  reportaje: {
    id: 'reportaje',
    label: 'Reportaje / Investigación',
    senales: 'Texto extenso, múltiples voces, documentos citados, datos propios y firma de periodistas que promete explicar o revelar a fondo.',
    queAuditar: [
      'Rigor documental y metodológico',
      'Derecho a réplica de todas las partes implicadas',
      'Trazabilidad de fuentes (enlaces a informes originales)',
      'Transparencia sobre los límites de la investigación',
    ],
    queNoExigir: [
      'Brevedad ni neutralidad artificial si la evidencia documental demuestra una irregularidad clara',
    ],
    criteriosAplicadosDefault: ['rigor_documental', 'derecho_a_replica', 'trazabilidad_de_fuentes', 'limites_explicitos'],
    criteriosExcluidosDefault: ['brevedad_informativa'],
  },
  entrevista: {
    id: 'entrevista',
    label: 'Entrevista',
    senales: 'Titular tipo «Nombre (y cargo): "Cita textual"». Predomina el diálogo pregunta-respuesta o declaraciones entrecomilladas de una sola persona.',
    queAuditar: [
      'Calidad de preguntas y repreguntas ante contradicciones o acusaciones graves',
      'Encuadre del titular (si vende como hecho probado una opinión del entrevistado)',
      'Contexto mínimo sobre quién es el entrevistado y si tiene interés de parte',
      'Verificación de cifras o datos duros que el entrevistado afirma sin metodología',
    ],
    queNoExigir: [
      'NO criticar la falta de «otra voz» ni de contraparte dentro de la entrevista misma (por definición tiene un solo entrevistado)',
    ],
    criteriosAplicadosDefault: ['calidad_de_repregunta', 'encuadre_del_titular', 'verificacion_datos_del_entrevistado', 'contexto_de_parte'],
    criteriosExcluidosDefault: ['exigencia_de_otra_voz_en_entrevista', 'unilateralidad_de_fuente_unica'],
  },
  opinion: {
    id: 'opinion',
    label: 'Columna / Opinión / Análisis',
    senales: 'Firma personal en sección Opinión/Columnistas, primera persona, adjetivos valorativos y tesis explícita.',
    queAuditar: [
      'Claridad sobre que es opinión y no noticia objetiva',
      'Veracidad de los datos de base usados para argumentar (la opinión es libre, los hechos no)',
      'Falacias argumentativas y saltos lógicos',
      'Posibles conflictos de interés no declarados',
    ],
    queNoExigir: [
      'Neutralidad, imparcialidad ni balance equitativo de voces',
    ],
    criteriosAplicadosDefault: ['veracidad_de_datos_base', 'consistencia_argumentativa', 'transparencia_opinion'],
    criteriosExcluidosDefault: ['neutralidad_informativa', 'balance_de_voces'],
  },
  gacetilla: {
    id: 'gacetilla',
    label: 'Gacetilla / Cable / Patrocinado',
    senales: 'Lenguaje corporativo o promocional, ausencia de preguntas incómodas, fuente única institucional/empresarial o etiqueta Brand Studio/Patrocinado.',
    queAuditar: [
      'Si se disfraza de noticia independiente sin avisar al lector',
      'Si reproduce afirmaciones publicitarias sin verificación',
    ],
    queNoExigir: [
      'Estándares de investigación periodística (pero sí señalar la falta de transparencia comercial o editorial)',
    ],
    criteriosAplicadosDefault: ['transparencia_comercial', 'verificacion_afirmaciones_promocionales'],
    criteriosExcluidosDefault: ['estandares_de_investigacion_profunda'],
  },
};

/** Heurística orientativa para sugerir género desde el titular y la ruta URL de la cobertura (el editor siempre confirma). */
export function sugerirGeneroPorTitular(titulo: string, sourceUrl?: string): GeneroPeriodistico {
  const clean = titulo.trim();
  const urlLower = (sourceUrl ?? '').toLowerCase();

  if (/\/(entrevistas?|dialogos?|mano-a-mano)\b/.test(urlLower)) return 'entrevista';
  if (/\/(opinion|opiniones|columnistas?|columnas?|editorial(?:es)?|tribuna)\b/.test(urlLower)) return 'opinion';
  if (/\/(brand-studio|espacio-patrocinado|patrocinad[oa]s?|publinotas?|contenido-comercial|infored)\b/.test(urlLower)) {
    return 'gacetilla';
  }
  if (/\/(investigacion(?:es)?|reportajes?|especiales?|informes?-especiales?)\b/.test(urlLower)) return 'reportaje';

  if (!clean) return 'noticia_dura';
  if (
    /^[^:]{3,90}:\s*[«“"']/.test(clean)
    || /:\s*[«“"'].{8,}[»”"']/.test(clean)
    || /\b(entrevista (?:a|con|exclusiva)|en di[aá]logo con|mano a mano con|reportaje a)\b/i.test(clean)
  ) {
    return 'entrevista';
  }
  if (/\b(opini[oó]n|columna|editorial|tribuna)\b/i.test(clean) || /\|\s*por\s+[A-ZÁÉÍÓÚÑ]/.test(clean)) {
    return 'opinion';
  }
  if (/\b(brand studio|espacio patrocinado|publinota|contenido comercial|solicitada|gacetilla)\b/i.test(clean)) {
    return 'gacetilla';
  }
  if (/\b(investigaci[oó]n|informe especial|trama|los documentos|as[ií] opera|radiograf[ií]a de)\b/i.test(clean)) {
    return 'reportaje';
  }
  return 'noticia_dura';
}

export const FuenteSchema = z.object({
  url: httpsUrlSchema,
  clase: ClaseFuente,
  titulo_corto: z.string().trim().min(3, 'El título corto requiere al menos 3 caracteres').max(120, 'Máximo 120 caracteres'),
  organismo_o_medio: z.string().trim().min(2, 'Indicá el organismo o medio'),
  fecha_documento: z.string().regex(/^\d{4}-\d{2}-\d{2}$/, 'Formato de fecha inválido (YYYY-MM-DD)'),
  revisada_por: z.string().trim().min(2).nullable(),
  revisada_en: z.string().trim().min(10).nullable(),
});

export const CitaSchema = z.object({
  texto: z
    .string()
    .trim()
    .min(3, 'La cita requiere al menos 3 caracteres')
    .refine((t) => contarPalabrasSimple(t) <= 15, 'Máximo 15 palabras'),
  url: httpsUrlSchema,
});

export const CifraSchema = z.object({
  valor: z.string().trim().min(1, 'Indicá el valor de la cifra'),
  unidad: z.string().trim().min(1, 'Indicá la unidad'),
  periodo: z.string().trim().min(1, 'Indicá el período'),
  base_comparativa: z.string().trim().nullable(),
  url: httpsUrlSchema,
});

export interface TablaContrasteFila {
  dimension: string;
  lo_que_dice_el_medio: string;
  medio?: string;
  evidencia: string;
}

/** Normalizes contrast-table rows (preferring `lo_que_dice_el_medio` over legacy `medio`). */
export function normalizeTablaContrasteRow(raw: unknown): TablaContrasteFila | null {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return null;
  const obj = raw as {
    dimension?: unknown;
    lo_que_dice_el_medio?: unknown;
    medio?: unknown;
    evidencia?: unknown;
    lo_que_muestra_la_evidencia?: unknown;
  };
  const dimension = typeof obj.dimension === 'string' ? obj.dimension.trim() : '';
  const dice = typeof obj.lo_que_dice_el_medio === 'string' && obj.lo_que_dice_el_medio.trim()
    ? obj.lo_que_dice_el_medio.trim()
    : (typeof obj.medio === 'string' ? obj.medio.trim() : '');
  const evidencia = typeof obj.evidencia === 'string' && obj.evidencia.trim()
    ? obj.evidencia.trim()
    : (typeof obj.lo_que_muestra_la_evidencia === 'string' ? obj.lo_que_muestra_la_evidencia.trim() : '');
  if (dimension.length < 2 || dimension.length > 90) return null;
  if (dice.length < 2 || dice.length > 280) return null;
  if (evidencia.length < 2 || evidencia.length > 280) return null;
  return { dimension, lo_que_dice_el_medio: dice, evidencia };
}

export const TablaContrasteFilaSchema = z
  .object({
    dimension: z.string().trim().min(2).max(90),
    lo_que_dice_el_medio: z.string().trim().min(2).max(280).optional(),
    medio: z.string().trim().min(2).max(280).optional(),
    evidencia: z.string().trim().min(2).max(280).optional(),
    lo_que_muestra_la_evidencia: z.string().trim().min(2).max(280).optional(),
  })
  .transform((raw, ctx) => {
    const dice = raw.lo_que_dice_el_medio?.trim() || raw.medio?.trim() || '';
    const evidencia = raw.evidencia?.trim() || raw.lo_que_muestra_la_evidencia?.trim() || '';
    if (dice.length < 2) {
      ctx.addIssue({
        code: 'custom',
        path: ['lo_que_dice_el_medio'],
        message: 'Falta la síntesis en lo_que_dice_el_medio',
      });
      return z.NEVER;
    }
    if (evidencia.length < 2) {
      ctx.addIssue({
        code: 'custom',
        path: ['evidencia'],
        message: 'Falta la columna evidencia en tabla_contraste',
      });
      return z.NEVER;
    }
    return {
      dimension: raw.dimension.trim(),
      lo_que_dice_el_medio: dice,
      evidencia,
    };
  });

export const NotasEditorSchema = z
  .object({
    formato: FormatoSchema,
    genero: GeneroSchema.optional(),
    lectura_completa: z.boolean().optional(),
    titular_analizado: z.string().trim().min(5, 'El titular analizado requiere al menos 5 caracteres').max(300).optional(),
    actores_clave: z.array(z.string().trim().min(2).max(120)).max(12, 'Máximo 12 actores clave').optional(),
    observaciones: z
      .array(z.string().trim().min(15, 'Cada observación requiere al menos 15 caracteres'))
      .min(3, 'Cargá al menos 3 observaciones propias')
      .max(8, 'Máximo 8 observaciones'),
    que_falta: z.string().trim().min(20, 'Describí qué falta (mínimo 20 caracteres)'),
    citas: z.array(CitaSchema).max(6, 'Máximo 6 citas textuales'),
    cifras: z.array(CifraSchema).max(10, 'Máximo 10 cifras'),
    fuentes: z.array(FuenteSchema).min(1, 'Agregá al menos una fuente'),
    editor: z.string().trim().min(2, 'Indicá el editor que firma'),
  })
  .superRefine((n, ctx) => {
    if (n.lectura_completa === false) {
      ctx.addIssue({
        code: 'custom',
        path: ['lectura_completa'],
        message: 'Regla 0: confirmá que leíste la pieza completa (~150+ palabras útiles, sin paywall ni recorte)',
      });
    }
    const primariaRevisada = n.fuentes.some(
      (f) => f.clase === 'fuente_primaria' && f.revisada_por !== null,
    );
    const coberturaRevisada = n.fuentes.some(
      (f) => f.clase === 'cobertura_analizada' && f.revisada_por !== null,
    );
    const tieneCobertura = n.fuentes.some((f) => f.clase === 'cobertura_analizada');

    if (n.formato === 'informe') {
      if (!primariaRevisada) {
        ctx.addIssue({
          code: 'custom',
          path: ['fuentes'],
          message: 'El informe verificado requiere al menos una fuente primaria externa revisada por una persona',
        });
      }
      if (!tieneCobertura) {
        ctx.addIssue({
          code: 'custom',
          path: ['fuentes'],
          message: 'El informe necesita la cobertura analizada como fuente (distinta de la fuente primaria)',
        });
      }
    } else if (!primariaRevisada && !coberturaRevisada) {
      ctx.addIssue({
        code: 'custom',
        path: ['fuentes'],
        message: 'La nota breve requiere al menos una fuente revisada por una persona (fuente primaria o cobertura analizada)',
      });
    }

    if (n.formato === 'nota_breve' && n.observaciones.length > 5) {
      ctx.addIssue({
        code: 'custom',
        path: ['observaciones'],
        message: 'La nota breve admite hasta 5 observaciones',
      });
    }
    if (n.formato === 'nota_breve' && n.citas.length > 3) {
      ctx.addIssue({
        code: 'custom',
        path: ['citas'],
        message: 'La nota breve admite hasta 3 citas',
      });
    }
  });

/** Esquema estricto exigido antes de generar borradores nuevos desde /admin (Regla 0 + Paso 1 obligatorios). */
export const NotasEditorGeneracionSchema = NotasEditorSchema.superRefine((n, ctx) => {
  if (!n.genero) {
    ctx.addIssue({
      code: 'custom',
      path: ['genero'],
      message: 'Paso 1 obligatorio: clasificá el género de la pieza antes de generar',
    });
  }
  if (n.lectura_completa !== true) {
    ctx.addIssue({
      code: 'custom',
      path: ['lectura_completa'],
      message: 'Regla 0 obligatoria: confirmá lectura completa de la pieza antes de generar',
    });
  }
});

export const BorradorSchema = z.object({
  formato: FormatoSchema,
  genero: GeneroSchema.optional(),
  titulo: z.string().trim().min(1, 'El título es obligatorio').max(90, 'Máximo 90 caracteres'),
  bajada: z.string().trim().min(1, 'La bajada es obligatoria'),
  parrafos: z.array(z.string().trim().min(1, 'Los párrafos no pueden estar vacíos')),
  tabla_contraste: z.array(TablaContrasteFilaSchema).max(5).optional(),
  criterios_aplicados: z.array(z.string().trim().min(2).max(80)).max(10).optional(),
  criterios_excluidos: z.array(z.string().trim().min(2).max(80)).max(10).optional(),
});

export const PreAnalisisPuntoCriticaSchema = z.object({
  dimension: z.string().trim().min(2).max(90),
  punto: z.string().trim().min(8).max(260),
  por_que_importa: z.string().trim().min(8).max(260),
});

export const PreAnalisisSolicitudSchema = z.object({
  url: httpsUrlSchema,
  title: z.string().trim().min(3, 'Indicá un titular orientativo de al menos 3 caracteres').max(350),
  publisher: z.string().trim().min(1).max(120).optional().default('Medio analizado'),
  fecha_documento: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).optional(),
  origin: z.enum(['gdelt', 'rss', 'manual']).optional().default('manual'),
  keySlot: z.number().int().min(0).max(20).optional(),
});

export const PreAnalisisResultadoSchema = z.object({
  estado_lectura: z.enum(['completa', 'incompleta', 'bloqueada']),
  analisis_modo: z.enum(['ia_y_lectura', 'ia_solo_metadatos', 'heuristico']),
  palabras_utiles: z.number().int().min(0),
  publicable: z.boolean(),
  genero: GeneroSchema,
  genero_indeterminado: z.boolean(),
  confianza: z.number().min(0).max(1),
  evidencia_clasificacion: z.string().trim().min(5).max(360),
  titular_exacto: z.string().trim().min(3).max(300),
  autor_pieza: z.string().trim().max(120),
  fecha_pieza: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
  actores_clave: z.array(z.string().trim().min(2).max(120)).max(12),
  puntos_critica: z.array(PreAnalisisPuntoCriticaSchema).min(1).max(6),
  observaciones_sugeridas: z.array(z.string().trim().min(15).max(340)).max(5),
  que_falta_sugerido: z.string().trim().max(600),
  citas_sugeridas: z.array(CitaSchema).max(3),
  cifras_sugeridas: z.array(CifraSchema).max(6),
  formato_sugerido: FormatoSchema,
  fuente_primaria_recomendada: z.string().trim().max(260),
  aviso_lectura: z.string().trim().max(340).nullable(),
});

export type PreAnalisisPuntoCritica = z.infer<typeof PreAnalisisPuntoCriticaSchema>;
export type PreAnalisisSolicitud = z.infer<typeof PreAnalisisSolicitudSchema>;
export type PreAnalisisResultado = z.infer<typeof PreAnalisisResultadoSchema>;

export type ClaseFuenteType = z.infer<typeof ClaseFuente>;
export type FuenteNota = z.infer<typeof FuenteSchema>;
export type CitaNota = z.infer<typeof CitaSchema>;
export type CifraNota = z.infer<typeof CifraSchema>;
export type NotasEditor = z.infer<typeof NotasEditorSchema>;
export type BorradorGenerado = z.infer<typeof BorradorSchema>;

/** Concatena observaciones, qué falta, titular, actores, cifras y fechas de fuentes para respaldar datos del borrador. */
export function construirTextoNotas(notas: NotasEditor): string {
  return [
    notas.titular_analizado ?? '',
    ...(notas.actores_clave ?? []),
    ...notas.observaciones,
    notas.que_falta,
    ...notas.cifras.map((c) => `${c.valor} ${c.unidad} ${c.periodo} ${c.base_comparativa ?? ''}`),
    ...notas.fuentes.map((f) => `${f.fecha_documento} ${f.titulo_corto} ${f.organismo_o_medio}`),
  ].join(' ');
}
