import { validateWeeklyEditorialDraft, type EditorialValidation, type WeeklyEditorialDraft } from './reglas';

export const MAX_EDITORIAL_CORRECTION_CYCLES = 3;
export const EDITORIAL_RUBRIC = ['fidelity', 'neutrality', 'caution', 'originality', 'source', 'clarity', 'format'] as const;
export type EditorialRubricDimension = typeof EDITORIAL_RUBRIC[number];
export type EditorialRubricScores = Record<EditorialRubricDimension, number>;
export type EditorialWorkflowState = 'pendiente_humano' | 'necesita_humano';

export interface EditorialReview {
  scores: EditorialRubricScores;
  notes: string[];
}

/** Provider boundary for an editor; integrations must be injected explicitly. */
export interface EditorialProvider {
  review(input: { draft: WeeklyEditorialDraft; validation: EditorialValidation; cycle: number }): Promise<EditorialReview> | EditorialReview;
  correct(input: { draft: WeeklyEditorialDraft; validation: EditorialValidation; review: EditorialReview; cycle: number }): Promise<WeeklyEditorialDraft> | WeeklyEditorialDraft;
}

export interface EditorialDecision {
  state: EditorialWorkflowState;
  correction_cycles: number;
  draft: WeeklyEditorialDraft;
  validation: EditorialValidation;
  review: EditorialReview;
  publication: 'disabled';
}

const SCORE_PASSING_THRESHOLD = 8;
const score = (value: number): number => Number.isFinite(value) && value >= 0 && value <= 10 ? Math.round(value) : Number.NaN;

/** Safe default: a deterministic mock, never an external LLM or publication adapter. */
export const mockEditorialProvider: EditorialProvider = {
  review: ({ validation }) => {
    const value = validation.valid ? 10 : 0;
    return {
      scores: {
        fidelity: value,
        neutrality: value,
        caution: value,
        originality: value,
        source: value,
        clarity: value,
        format: value,
      },
      notes: validation.issues.map((issue) => `${issue.path}: ${issue.message}`),
    };
  },
  correct: ({ draft }) => draft,
};

function isPassing(review: EditorialReview): boolean {
  return EDITORIAL_RUBRIC.every((dimension) => {
    const value = review.scores[dimension];
    return Number.isFinite(value) && value >= SCORE_PASSING_THRESHOLD && value <= 10;
  });
}

function normalizeReview(review: EditorialReview): EditorialReview {
  return {
    scores: Object.fromEntries(EDITORIAL_RUBRIC.map((dimension) => [dimension, score(review.scores[dimension])])) as EditorialRubricScores,
    notes: Array.isArray(review.notes) ? review.notes.filter((note) => typeof note === 'string') : [],
  };
}

/**
 * Runs a bounded editorial review/correction loop. A passing automated review only creates a
 * human-review queue item; unresolved drafts are escalated. There is intentionally no publish state.
 */
export async function reviewEditorialDraft(
  initialDraft: WeeklyEditorialDraft,
  provider: EditorialProvider = mockEditorialProvider,
): Promise<EditorialDecision> {
  let draft = initialDraft;
  let validation = validateWeeklyEditorialDraft(draft);
  let correctionCycles = 0;
  let review = normalizeReview(await provider.review({ draft, validation, cycle: 0 }));

  while ((!validation.valid || !isPassing(review)) && correctionCycles < MAX_EDITORIAL_CORRECTION_CYCLES) {
    correctionCycles += 1;
    draft = await provider.correct({ draft, validation, review, cycle: correctionCycles });
    validation = validateWeeklyEditorialDraft(draft);
    review = normalizeReview(await provider.review({ draft, validation, cycle: correctionCycles }));
  }

  return {
    state: validation.valid && isPassing(review) ? 'pendiente_humano' : 'necesita_humano',
    correction_cycles: correctionCycles,
    draft,
    validation,
    review,
    publication: 'disabled',
  };
}
