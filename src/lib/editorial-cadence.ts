/**
 * Regla de ritmo editorial (Sección 9 + Reglas nuevas):
 * máximo 2 o 3 publicaciones por semana, separadas al menos por un día (24 h).
 * Bloquea publicar varias piezas en cuestión de minutos o dentro de las mismas 24 horas.
 */

export const MAX_PUBLICATIONS_PER_WEEK = 3;
export const MIN_HOURS_BETWEEN_PUBLICATIONS = 24;
export const CADENCE_WEEK_WINDOW_DAYS = 7;

export interface CadenceEvaluationResult {
  allowed: boolean;
  publishedInLast7Days: number;
  hoursSinceLastPublication: number | null;
  nextAllowedAt: string | null;
  blockedReasons: string[];
}

export function evaluatePublicationCadence(
  publishedTimestamps: readonly (string | null | undefined)[],
  options?: { now?: Date; maxPerWeek?: number; minHoursBetween?: number },
): CadenceEvaluationResult {
  const now = options?.now ?? new Date();
  const nowMs = now.getTime();
  const maxPerWeek = options?.maxPerWeek ?? MAX_PUBLICATIONS_PER_WEEK;
  const minHoursBetween = options?.minHoursBetween ?? MIN_HOURS_BETWEEN_PUBLICATIONS;

  const validTimestampsMs = publishedTimestamps
    .map((raw) => (typeof raw === 'string' && raw.trim() ? Date.parse(raw) : Number.NaN))
    .filter((ms) => !Number.isNaN(ms) && ms <= nowMs)
    .sort((a, b) => b - a);

  const weekCutoffMs = nowMs - CADENCE_WEEK_WINDOW_DAYS * 24 * 60 * 60 * 1000;
  const recentWeekMs = validTimestampsMs.filter((ms) => ms >= weekCutoffMs);
  const publishedInLast7Days = recentWeekMs.length;

  const latestMs = validTimestampsMs[0] ?? null;
  const hoursSinceLastPublication =
    latestMs !== null ? Math.round(((nowMs - latestMs) / 3_600_000) * 100) / 100 : null;

  const blockedReasons: string[] = [];
  let nextAllowedAtMs: number | null = null;

  if (latestMs !== null && nowMs - latestMs < minHoursBetween * 3_600_000) {
    const elapsedMs = nowMs - latestMs;
    const elapsedMinutes = Math.max(1, Math.round(elapsedMs / 60_000));
    const waitLabel = elapsedMinutes < 60 ? `${elapsedMinutes} minutos` : `${(elapsedMs / 3_600_000).toFixed(1)} horas`;
    const slotMs = latestMs + minHoursBetween * 3_600_000;
    nextAllowedAtMs = Math.max(nextAllowedAtMs ?? 0, slotMs);
    blockedReasons.push(
      `Regla de separación mínima: debe pasar al menos ${minHoursBetween} horas (1 día) entre publicaciones y la última fue hace ${waitLabel} (próxima ventana: ${new Date(slotMs).toISOString()}).`,
    );
  }

  if (publishedInLast7Days >= maxPerWeek) {
    const oldestRelevant = recentWeekMs[maxPerWeek - 1];
    if (oldestRelevant !== undefined) {
      const slotMs = oldestRelevant + CADENCE_WEEK_WINDOW_DAYS * 24 * 60 * 60 * 1000;
      nextAllowedAtMs = Math.max(nextAllowedAtMs ?? 0, slotMs);
    }
    blockedReasons.push(
      `Regla de ritmo semanal: ya hay ${publishedInLast7Days} publicaciones en los últimos ${CADENCE_WEEK_WINDOW_DAYS} días (máximo ${maxPerWeek} por semana).`,
    );
  }

  return {
    allowed: blockedReasons.length === 0,
    publishedInLast7Days,
    hoursSinceLastPublication,
    nextAllowedAt: nextAllowedAtMs !== null ? new Date(nextAllowedAtMs).toISOString() : null,
    blockedReasons,
  };
}
