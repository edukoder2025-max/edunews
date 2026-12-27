import { z } from 'zod';
import { esNombreRevisorHumano, sanitizeSourceUrl } from '../editorial-schemas';

const contarPalabras = (value: string): number =>
  value.trim() === '' ? 0 : value.trim().split(/\s+/u).filter(Boolean).length;

export const HttpsUrlSchema = z
  .string()
  .trim()
  .transform(sanitizeSourceUrl)
  .pipe(
    z
      .string()
      .url('La URL debe ser válida')
      .refine((u) => /^https:\/\//i.test(u), 'Solo se admiten enlaces HTTPS'),
  );

export const EstadoPipelineSchema = z.enum([
  'candidata',
  'aprobada_por_humano',
  'tema_cargado',
  'preflight_ok',
  'analizado',
  'verificado',
  'borrador',
  'redactado',
  'auditado',
  'pendiente_humano',
  'publicado',
  'sin_base',
  'fuente_no_localizada',
  'sin_hallazgos',
  'descartado_por_genero',
  'necesita_humano',
  'descartado',
]);

export type EstadoPipeline = z.infer<typeof EstadoPipelineSchema>;

export const ESTADOS_ARCHIVADOS = new Set<EstadoPipeline>([
  'sin_base',
  'sin_hallazgos',
  'descartado_por_genero',
  'descartado',
]);

export const PipelineRolSchema = z.enum(['ANALISTA', 'VERIFICADOR', 'REDACTOR', 'AUDITOR']);
export type PipelineRol = z.infer<typeof PipelineRolSchema>;

export const PipelineGeneroSchema = z.enum([
  'noticia_dura',
  'analisis',
  'opinion',
  'entretenimiento_celebridades',
  'otro',
]);
export type PipelineGenero = z.infer<typeof PipelineGeneroSchema>;

// Afirmación verificable compartida por Radar (Etapa 0) y Analista (Etapa 1).
export const AnalistaAfirmacionSchema = z.object({
  id: z.string().trim().min(1).max(20),
  texto: z
    .string()
    .trim()
    .min(5)
    .refine((t) => contarPalabras(t) <= 30, 'La afirmación debe parafrasearse en máximo 30 palabras'),
  tipo: z.enum(['hecho', 'cifra', 'atribucion', 'inferencia']),
  cita_corta: z
    .string()
    .trim()
    .min(3)
    .refine((t) => contarPalabras(t) <= 15, 'Cita literal de máximo 15 palabras')
    .nullable(),
  verificable_con: z.string().trim().min(3).max(260),
});

export type AnalistaAfirmacion = z.infer<typeof AnalistaAfirmacionSchema>;

export const RadarPuntajeSchema = z.object({
  verificabilidad: z.number().min(0).max(30),
  relevancia_publica: z.number().min(0).max(25),
  riqueza_contraste: z.number().min(0).max(20),
  novedad: z.number().min(0).max(15),
  equilibrio: z.number().min(0).max(10),
  total: z.number().min(0).max(100),
});

export type RadarPuntaje = z.infer<typeof RadarPuntajeSchema>;

export const RadarDescartadaSchema = z.object({
  url: z.string().trim().max(500).optional(),
  medio: z.string().trim().min(1).max(120),
  titular: z.string().trim().max(240).optional(),
  motivo: z.string().trim().min(3).max(320),
});

export const PreflightInputSchema = z.object({
  url: HttpsUrlSchema,
  medio: z.string().trim().min(2, 'Seleccioná un medio curado').max(120),
  publicado_segun_medio: z
    .string()
    .regex(/^\d{4}-\d{2}-\d{2}$/, 'La fecha de publicación del medio (YYYY-MM-DD) es obligatoria'),
  observaciones: z.array(z.string().trim().min(5).max(500)).max(8).optional().default([]),
  citas_cortas: z
    .array(
      z.object({
        texto: z
          .string()
          .trim()
          .min(3)
          .refine((t) => contarPalabras(t) <= 15, 'Cita breve: máximo 15 palabras'),
        url: HttpsUrlSchema,
      }),
    )
    .max(6)
    .optional()
    .default([]),
  fuentes_editor: z
    .array(
      z.object({
        url: HttpsUrlSchema,
        clase: z
          .enum(['fuente_primaria', 'fuente_declarativa', 'cobertura_analizada', 'contexto'])
          .default('fuente_primaria'),
        organismo: z.string().trim().min(2).max(120),
        fecha_documento: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).optional(),
        revisada_por: z
          .string()
          .trim()
          .refine((v) => esNombreRevisorHumano(v), 'revisada_por exige nombre humano real')
          .nullable()
          .optional(),
      }),
    )
    .max(6)
    .optional()
    .default([]),
  titular_orientativo: z.string().trim().min(3).max(240).optional(),
  enfoque_profesional: z.array(z.string().trim().min(2).max(140)).max(8).optional().default([]),
  prioridad: z.enum(['normal', 'alta']).optional().default('normal'),
  origen: z.enum(['manual', 'radar_diario']).optional().default('manual'),
  estado_inicial: z.enum(['candidata', 'aprobada_por_humano', 'tema_cargado']).optional(),
  genero_sugerido: PipelineGeneroSchema.optional(),
  version_vista: z.string().trim().max(60).optional(),
  afirmaciones_iniciales: z.array(AnalistaAfirmacionSchema).max(6).optional().default([]),
  fuente_primaria_ubicacion: z.string().trim().min(3).max(300).optional(),
  puntaje_radar: RadarPuntajeSchema.optional(),
  hipotesis_neutral: z.string().trim().min(5).max(320).optional(),
  riesgos: z.array(z.string().trim().min(3).max(220)).max(6).optional().default([]),
  descartadas_lote: z.array(RadarDescartadaSchema).max(20).optional().default([]),
  motivo_seleccion: z.string().trim().min(5).max(320).optional(),
  lote_fecha: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).optional(),
});

export type PreflightInput = z.infer<typeof PreflightInputSchema>;

// ETAPA 1 — ANALISTA

export const AnalistaOutputSchema = z.object({
  genero: PipelineGeneroSchema,
  titular_pieza: z.string().trim().min(3).max(300),
  afirmaciones: z.array(AnalistaAfirmacionSchema).max(15),
  encuadre: z.object({
    voces: z.array(z.string().trim().min(1).max(140)).max(20),
    lenguaje_cargado: z.array(z.string().trim().min(1).max(140)).max(20),
    omisiones_sospechadas: z.array(z.string().trim().min(1).max(240)).max(15),
  }),
  fuentes_primarias_candidatas: z
    .array(
      z.object({
        descripcion: z.string().trim().min(3).max(260),
        organismo: z.string().trim().min(2).max(140),
        url: HttpsUrlSchema.nullable(),
      }),
    )
    .max(10),
  recomendacion: z.enum(['continuar', 'descartar_por_genero', 'descartar_sin_verificable']),
});

export type AnalistaOutput = z.infer<typeof AnalistaOutputSchema>;

// ETAPA 2 — VERIFICADOR
export const LibroEntradaSchema = z.object({
  afirmacion_id: z.string().trim().min(1).max(20),
  evidencia: z.object({
    fuente_url: HttpsUrlSchema,
    ubicacion: z.string().trim().min(2).max(200),
    cita_corta: z
      .string()
      .trim()
      .min(3)
      .refine((t) => contarPalabras(t) <= 15, 'La cita corta no puede superar 15 palabras')
      .nullable(),
    dato: z.string().trim().min(2).max(400),
  }),
  estado: z.enum(['documentado', 'atribuido', 'inferido', 'no_verificado', 'contradice']),
  nota: z.string().trim().max(400).default(''),
});

export const VerificadorCifraSchema = z.object({
  valor: z.string().trim().min(1).max(80),
  unidad: z.string().trim().min(1).max(80),
  periodo: z.string().trim().min(1).max(80),
  base_comparativa: z.string().trim().max(200).default(''),
  fuente_url: HttpsUrlSchema,
});

export const VerificadorFuenteSchema = z.object({
  url: HttpsUrlSchema,
  clase: z.enum(['fuente_primaria', 'fuente_declarativa', 'cobertura_analizada', 'contexto']),
  organismo: z.string().trim().min(2).max(140),
  fecha_documento: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
});

export const TaxonomiaEmisorVerificadaSchema = z.object({
  emisor: z.string().trim().min(2).max(120),
  fuente_url: HttpsUrlSchema,
  criterio: z.string().trim().min(3).max(260).optional(),
});

export const VerificadorHallazgoSchema = z.object({
  tipo: z.enum(['error_factual', 'omision_relevante', 'encuadre_discutible', 'consistente']),
  afirmacion_id: z.string().trim().min(1).max(20),
  cita_pieza: z
    .string()
    .trim()
    .min(3)
    .refine((t) => contarPalabras(t) <= 15, 'La cita literal de la pieza admite máximo 15 palabras')
    .nullable()
    .optional(),
  dato_correcto: z.string().trim().min(4).max(450),
  fuente_url: HttpsUrlSchema,
  gravedad: z.enum(['alta', 'media', 'baja']),
  es_cita_de_tercero: z.boolean().optional(),
  medio_la_hace_suya: z.boolean().optional(),
  es_reparo_nomenclatura: z.boolean().optional(),
  taxonomia_emisor_verificada: TaxonomiaEmisorVerificadaSchema.nullable().optional(),
});

export const VerificadorOutputSchema = z.object({
  libro: z.array(LibroEntradaSchema).max(25).optional().default([]),
  cifras: z.array(VerificadorCifraSchema).max(20).optional().default([]),
  fuentes: z.array(VerificadorFuenteSchema).max(15).optional().default([]),
  hallazgos: z.array(VerificadorHallazgoSchema).max(20).optional().default([]),
  documento_clave_inaccesible: z.boolean().optional(),
  documentos_inaccesibles: z.array(z.string().trim().min(2).max(200)).max(10).optional(),
  veredicto: z.enum(['con_hallazgos', 'sin_hallazgos', 'sin_base', 'fuente_no_localizada']),
});

export type LibroEntrada = z.infer<typeof LibroEntradaSchema>;
export type VerificadorCifra = z.infer<typeof VerificadorCifraSchema>;
export type VerificadorFuente = z.infer<typeof VerificadorFuenteSchema>;
export type VerificadorHallazgo = z.infer<typeof VerificadorHallazgoSchema>;
export type VerificadorOutput = z.infer<typeof VerificadorOutputSchema>;

// ETAPA 3 — REDACTOR
export const RedactorDraftSchema = z.object({
  formato: z.enum(['informe', 'nota_breve']),
  titulo: z.string().trim().min(5).max(90),
  bajada: z
    .string()
    .trim()
    .min(5)
    .refine((b) => contarPalabras(b) <= 35, 'La bajada admite hasta 35 palabras'),
  meta_descripcion: z.string().trim().min(10).max(155).optional(),
  derecho_a_replica: z.string().trim().max(1500).nullable().optional(),
  parrafos: z.array(z.string().trim().min(20)).min(4).max(7),
});

export const RedactorNotasInsuficientesSchema = z.object({
  error: z.literal('notas_insuficientes'),
});

export const RedactorResponseSchema = z.union([RedactorDraftSchema, RedactorNotasInsuficientesSchema]);
export type RedactorDraft = z.infer<typeof RedactorDraftSchema>;

// ETAPA 4 — AUDITORA
export const PuntajesAuditoriaSchema = z.object({
  fidelidad: z.number().min(0).max(10),
  neutralidad: z.number().min(0).max(10),
  cautela: z.number().min(0).max(10),
  aporte: z.number().min(0).max(10),
  fuentes: z.number().min(0).max(10),
  claridad: z.number().min(0).max(10),
});

export const AuditorOutputSchema = z.object({
  veredicto: z.enum(['aprobado', 'corregir', 'rechazar']),
  puntajes: PuntajesAuditoriaSchema,
  problemas: z
    .array(
      z.object({
        fragmento: z.string().trim().min(1).max(400),
        motivo: z.string().trim().min(3).max(400),
      }),
    )
    .max(20),
  objeciones_fuertes: z.array(z.string().trim().min(3).max(400)).max(15),
  instrucciones_correccion: z.array(z.string().trim().min(3).max(400)).max(20),
  resumen_para_dueno: z
    .string()
    .trim()
    .min(5)
    .refine((s) => contarPalabras(s) <= 40, 'El resumen para el dueño admite hasta 40 palabras'),
});

export type AuditorOutput = z.infer<typeof AuditorOutputSchema>;
export type PuntajesAuditoria = z.infer<typeof PuntajesAuditoriaSchema>;

// PROTOCOLO MAESTRO DE INVESTIGACIÓN PROFUNDA (Fases 2, 6, 7, 10, 11, 12, 15 y 16)
export const PruebaRobustezResultadoSchema = z.enum(['pasa', 'matiz', 'falla', 'no_aplica']);

export const PruebaRobustezItemSchema = z.object({
  resultado: PruebaRobustezResultadoSchema,
  evidencia: z.string().trim().min(3).max(400),
});

/** 14 pruebas de robustez del Protocolo Maestro (compatibles con cargas previas de 10 pruebas). */
export const PruebasRobustezSchema = z.object({
  calendario: PruebaRobustezItemSchema,
  aritmetica: PruebaRobustezItemSchema,
  anacronismo: PruebaRobustezItemSchema,
  unidades: PruebaRobustezItemSchema,
  criterio_medio: PruebaRobustezItemSchema,
  origen: PruebaRobustezItemSchema,
  convencion: PruebaRobustezItemSchema,
  revisiones: PruebaRobustezItemSchema,
  version: PruebaRobustezItemSchema.optional(),
  definiciones: PruebaRobustezItemSchema.optional(),
  materialidad: PruebaRobustezItemSchema.optional(),
  disponibilidad: PruebaRobustezItemSchema.optional(),
  causas: PruebaRobustezItemSchema.optional(),
  reproducibilidad: PruebaRobustezItemSchema.optional(),
  // Claves legadas de 10 pruebas mantenidas por compatibilidad
  explicacion_inocente: PruebaRobustezItemSchema.optional(),
  relevancia: PruebaRobustezItemSchema.optional(),
});

export const PruebasRobustez14Schema = z.object({
  calendario: PruebaRobustezItemSchema,
  aritmetica: PruebaRobustezItemSchema,
  anacronismo: PruebaRobustezItemSchema,
  unidades: PruebaRobustezItemSchema,
  criterio_medio: PruebaRobustezItemSchema,
  origen: PruebaRobustezItemSchema,
  convencion: PruebaRobustezItemSchema,
  revisiones: PruebaRobustezItemSchema,
  version: PruebaRobustezItemSchema,
  definiciones: PruebaRobustezItemSchema,
  materialidad: PruebaRobustezItemSchema,
  disponibilidad: PruebaRobustezItemSchema,
  causas: PruebaRobustezItemSchema,
  reproducibilidad: PruebaRobustezItemSchema,
});

export const CapturaPiezaSchema = z.object({
  url_canonica: HttpsUrlSchema,
  medio: z.string().trim().min(2).max(120),
  autor_o_seccion: z.string().trim().max(180).optional(),
  fecha_publicacion: z.string().trim().min(10).max(40),
  fecha_actualizacion: z.string().trim().max(40).nullable().optional(),
  visto_en: z.string().trim().min(10).max(40),
  contenido_hash: z.string().trim().regex(/^[a-f0-9]{64}$/i, 'contenido_hash debe ser SHA-256 hex'),
  titular_html: z.string().trim().min(3).max(300).optional(),
  titular_url_o_social: z.string().trim().max(300).optional(),
  difiere_titular: z.boolean().optional(),
  es_republicacion: z.boolean().optional(),
  url_original: HttpsUrlSchema.nullable().optional(),
  enlaces_fuente_en_pieza: z.array(z.object({ url: HttpsUrlSchema, funciona: z.boolean() })).max(20).optional(),
});

export const ReplicacionCiegaSchema = z.object({
  ejecutada: z.boolean(),
  coincidencia_total: z.boolean(),
  discrepancias_resueltas: z.string().trim().min(3).max(500),
});

export const HipotesisRivalSchema = z.object({
  hipotesis: z.string().trim().min(5).max(300),
  evidencia_descarte: z.string().trim().min(5).max(400),
  descartada: z.boolean(),
});

export const PruebaSimetriaSchema = z.object({
  aplicada: z.boolean(),
  nota: z.string().trim().min(5).max(400),
});

export const TesisFalsableSchema = z.object({
  tesis: z.string().trim().min(10).max(350),
  dato_que_la_refutaria: z.string().trim().min(10).max(350),
});

export const RevisionesCuatroLentesSchema = z.object({
  editor_hostil: z.string().trim().min(5).max(500),
  lector_no_experto: z.string().trim().min(5).max(400),
  editor_medio_auditado: z.string().trim().min(5).max(500),
  chequeo_etico_legal: z.string().trim().min(5).max(400),
});

export const ScriptVerificacionSchema = z.object({
  nombre: z.string().trim().min(2).max(120),
  formula_o_comando: z.string().trim().min(3).max(500),
  salida_resumen: z.string().trim().min(2).max(500),
});

export const CondicionesParadaSchema = z.object({
  activada: z.boolean(),
  motivos: z.array(z.string().trim().min(3).max(260)).max(10).default([]),
});

export const ManifiestoOracionSchema = z.object({
  oracion: z.string().trim().min(5).max(500),
  fuente_url: HttpsUrlSchema,
  ubicacion: z.string().trim().min(2).max(200),
});

export const TablaContrasteCortaRowSchema = z.object({
  afirmacion: z.string().trim().min(4).max(240),
  documento: z.string().trim().min(4).max(240),
  estado: z.enum(['documentado', 'atribuido', 'inferido', 'no_verificado', 'contradice', 'matiz']),
});

export const FichaAprobacionSensibleSchema = z.object({
  dato_o_cita: z.string().trim().min(3).max(260),
  fuente_url: HttpsUrlSchema,
  ubicacion: z.string().trim().min(2).max(200),
});

export const ConfianzaGlobalSchema = z.object({
  nivel: z.enum(['alto', 'medio', 'bajo']),
  motivo: z.string().trim().min(5).max(400),
});

/** Ficha de aprobación de 7 puntos (Fase 12). Mantiene compatibilidad con fichas previas de 5 puntos. */
export const FichaAprobacionSchema = z.object({
  hallazgo_y_prueba: z.string().trim().min(10).max(500),
  tres_sensibles: z.array(FichaAprobacionSensibleSchema).min(1).max(5),
  resumen_14_pruebas: z.string().trim().min(10).max(800).optional(),
  resumen_10_pruebas: z.string().trim().min(10).max(700).optional(),
  mejor_objecion_y_respuesta: z.string().trim().min(10).max(600),
  no_verificado: z.string().trim().min(4).max(500),
  confianza_global: ConfianzaGlobalSchema.optional(),
  riesgo_reputacional_y_legal: z.string().trim().min(5).max(500).optional(),
}).refine(
  (f) => Boolean(f.resumen_14_pruebas || f.resumen_10_pruebas),
  'Debe incluir resumen_14_pruebas (o resumen_10_pruebas legado).',
);

/** Ficha estricta de 7 puntos obligatoria bajo protocolo_maestro=true. */
export const FichaAprobacion7Schema = z.object({
  hallazgo_y_prueba: z.string().trim().min(10).max(500),
  tres_sensibles: z.array(FichaAprobacionSensibleSchema).min(1).max(5),
  resumen_14_pruebas: z.string().trim().min(10).max(800),
  mejor_objecion_y_respuesta: z.string().trim().min(10).max(600),
  no_verificado: z.string().trim().min(4).max(500),
  confianza_global: ConfianzaGlobalSchema,
  riesgo_reputacional_y_legal: z.string().trim().min(5).max(500),
});

export type PruebaRobustezItem = z.infer<typeof PruebaRobustezItemSchema>;
export type PruebasRobustez = z.infer<typeof PruebasRobustezSchema>;
export type PruebasRobustez14 = z.infer<typeof PruebasRobustez14Schema>;
export type CapturaPieza = z.infer<typeof CapturaPiezaSchema>;
export type ReplicacionCiega = z.infer<typeof ReplicacionCiegaSchema>;
export type HipotesisRival = z.infer<typeof HipotesisRivalSchema>;
export type PruebaSimetria = z.infer<typeof PruebaSimetriaSchema>;
export type TesisFalsable = z.infer<typeof TesisFalsableSchema>;
export type RevisionesCuatroLentes = z.infer<typeof RevisionesCuatroLentesSchema>;
export type ScriptVerificacion = z.infer<typeof ScriptVerificacionSchema>;
export type CondicionesParada = z.infer<typeof CondicionesParadaSchema>;
export type ManifiestoOracion = z.infer<typeof ManifiestoOracionSchema>;
export type TablaContrasteCortaRow = z.infer<typeof TablaContrasteCortaRowSchema>;
export type FichaAprobacion = z.infer<typeof FichaAprobacionSchema>;
export type FichaAprobacion7 = z.infer<typeof FichaAprobacion7Schema>;

