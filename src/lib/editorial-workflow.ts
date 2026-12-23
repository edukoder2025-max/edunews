import { reviewEditorialDraft, type EditorialProvider } from './editora';
import type { WeeklyEditorialDraft } from './reglas';

export const MAX_MOCK_EDITORIAL_CYCLES = 3;
export type EditorialCycleResult = Awaited<ReturnType<typeof reviewEditorialDraft>>;

/** Backward-compatible name for the mock-only, never-publish editorial workflow. */
export async function runMockEditorialCycles(
  initialDraft: WeeklyEditorialDraft,
  provider?: EditorialProvider,
): Promise<EditorialCycleResult> {
  return reviewEditorialDraft(initialDraft, provider);
}
