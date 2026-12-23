import { z } from 'zod';

export const CLICKBAIT_CRITERIA = [
  'sensacionalismo',
  'curiosidad_forzada',
  'omision_contextual',
  'carga_emocional',
  'exageracion_promesa',
] as const;

export const ClickbaitCriterionSchema = z.object({
  criterio: z.enum(CLICKBAIT_CRITERIA),
  puntaje: z.number().int().min(0).max(100),
  fundamento: z.string().trim().min(1).max(600).superRefine((value, ctx) => {
    const quoted = value.matchAll(/["“]([^"”]+)["”]/gu);
    for (const match of quoted) {
      const words = match[1].trim().split(/\s+/u).filter(Boolean).length;
      if (words > 15) {
        ctx.addIssue({ code: z.ZodIssueCode.custom, message: 'Quoted fragments must be no longer than 15 words' });
        break;
      }
    }
  }),
}).strict();

export const ClickbaitAnalysisSchema = z.object({
  criterios: z.array(ClickbaitCriterionSchema).length(CLICKBAIT_CRITERIA.length),
}).strict().superRefine(({ criterios }, ctx) => {
  const names = criterios.map(({ criterio }) => criterio);
  if (new Set(names).size !== CLICKBAIT_CRITERIA.length || CLICKBAIT_CRITERIA.some((name) => !names.includes(name))) {
    ctx.addIssue({ code: z.ZodIssueCode.custom, message: 'Exactly one score for each criterion is required', path: ['criterios'] });
  }
});

export const ClickbaitHeadlineSchema = z.object({
  id: z.string().uuid(),
  title: z.string().trim().min(1).max(500),
  sourceUrl: z.string().url().refine((value) => value.startsWith('https://'), 'Source URL must use HTTPS'),
  titleHash: z.string().regex(/^[a-f0-9]{64}$/),
  mediumId: z.string().uuid(),
}).strict();

export type ClickbaitAnalysis = z.infer<typeof ClickbaitAnalysisSchema>;
export type ClickbaitHeadline = z.infer<typeof ClickbaitHeadlineSchema>;
export type ClickbaitCriterion = z.infer<typeof ClickbaitCriterionSchema>;

export function overallClickbaitScore(analysis: ClickbaitAnalysis): number {
  const average = analysis.criterios.reduce((sum, item) => sum + item.puntaje, 0) / CLICKBAIT_CRITERIA.length;
  return Math.round(average);
}
