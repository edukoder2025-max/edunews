import { z } from 'zod';

const contarPalabrasSimple = (t: string): number =>
  t.trim() === '' ? 0 : t.trim().split(/\s+/).filter(Boolean).length;

const httpsUrlSchema = z
  .string()
  .trim()
  .url('La URL debe ser válida')
  .refine((u) => /^https:\/\//i.test(u), 'La URL debe usar HTTPS');

export const ClaseFuente = z.enum(['fuente_primaria', 'cobertura_analizada', 'contexto']);
export const FormatoSchema = z.enum(['informe', 'nota_breve']);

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

export const NotasEditorSchema = z
  .object({
    formato: FormatoSchema,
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
    const primariaRevisada = n.fuentes.some(
      (f) => f.clase === 'fuente_primaria' && f.revisada_por !== null,
    );
    if (!primariaRevisada) {
      ctx.addIssue({
        code: 'custom',
        path: ['fuentes'],
        message: 'Falta al menos una fuente primaria revisada por una persona',
      });
    }
    if (n.formato === 'informe' && !n.fuentes.some((f) => f.clase === 'cobertura_analizada')) {
      ctx.addIssue({
        code: 'custom',
        path: ['fuentes'],
        message: 'El informe necesita la cobertura analizada como fuente',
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

export const BorradorSchema = z.object({
  formato: FormatoSchema,
  titulo: z.string().trim().min(1, 'El título es obligatorio').max(90, 'Máximo 90 caracteres'),
  bajada: z.string().trim().min(1, 'La bajada es obligatoria'),
  parrafos: z.array(z.string().trim().min(1, 'Los párrafos no pueden estar vacíos')),
});

export type ClaseFuenteType = z.infer<typeof ClaseFuente>;
export type FuenteNota = z.infer<typeof FuenteSchema>;
export type CitaNota = z.infer<typeof CitaSchema>;
export type CifraNota = z.infer<typeof CifraSchema>;
export type NotasEditor = z.infer<typeof NotasEditorSchema>;
export type BorradorGenerado = z.infer<typeof BorradorSchema>;

/** Concatena observaciones, qué falta, cifras y fechas de fuentes para respaldar números del borrador. */
export function construirTextoNotas(notas: NotasEditor): string {
  return [
    ...notas.observaciones,
    notas.que_falta,
    ...notas.cifras.map((c) => `${c.valor} ${c.unidad} ${c.periodo} ${c.base_comparativa ?? ''}`),
    ...notas.fuentes.map((f) => `${f.fecha_documento} ${f.titulo_corto}`),
  ].join(' ');
}
