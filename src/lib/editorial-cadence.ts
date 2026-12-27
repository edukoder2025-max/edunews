/**
 * Regla de ritmo editorial y compuertas (Protocolo de Redacción Profunda):
 * - Fase inicial (2 semanas): máximo 1 informe por día (calendario ART, UTC-3).
 * - Objetivo: hasta 2 informes por día en horarios fijos (12:00 y 18:00 ART),
 *   separados por al menos 4 horas. Nunca dos piezas al mismo tiempo ni en lote.
 * - Cuarentena mínima: 3 horas entre el borrador final y la publicación.
 * - Regla de bajada automática: si en 7 días hay más de 1 corrección o cualquier
 *   error de gravedad alta en una pieza publicada, el ritmo baja a 1 por día hasta
 *   cumplir 7 días sin correcciones y confirmación explícita del editor humano.
 */

export const INITIAL_PHASE_MAX_PER_DAY = 1;
export const TARGET_MAX_PER_DAY = 2;
export const FIXED_SLOTS_ART = ['12:00', '18:00'] as const;
export const MIN_HOURS_BETWEEN_PUBLICATIONS = 4;
export const MIN_QUARANTINE_HOURS = 3;
export const INITIAL_PHASE_DAYS = 14;
export const DOWNGRADE_WINDOW_DAYS = 7;
export const DOWNGRADE_CORRECTIONS_THRESHOLD = 1;
export const CADENCE_WEEK_WINDOW_DAYS = 7;
export const ART_UTC_OFFSET_MINUTES = -180;
export const OVERNIGHT_ART_START_HOUR = 0;
export const OVERNIGHT_ART_END_HOUR = 8; // 00:00–07:59 ART: nunca se publica de madrugada.

/** @deprecated Mantenido solo por compatibilidad con lectores previos; el protocolo vigente regula por día y separación de 4 h. */
export const MAX_PUBLICATIONS_PER_WEEK = 14;

export type CadencePhase = 'inicial' | 'objetivo';

export interface CadenceEvaluationOptions {
  now?: Date;
  phase?: CadencePhase;
  maxPerDay?: number;
  maxPerWeek?: number;
  minHoursBetween?: number;
  draftReadyAt?: string | null;
  minQuarantineHours?: number;
  recentCorrections7d?: number;
  hasHighSeverityPublishedError7d?: boolean;
  wasDowngraded?: boolean;
  downgradeConfirmedCleared?: boolean;
  enforceArtPublishHours?: boolean;
  timeZoneOffsetMinutes?: number;
}

export interface CadenceEvaluationResult {
  allowed: boolean;
  phase: CadencePhase;
  effectiveMaxPerDay: number;
  downgradeActive: boolean;
  downgradeReason: string | null;
  publishedTodayArt: number;
  publishedInLast7Days: number;
  hoursSinceLastPublication: number | null;
  quarantineElapsedHours: number | null;
  quarantinePassed: boolean;
  artHour: number;
  isOvernightArt: boolean;
  recommendedSlotsArt: readonly string[];
  nextAllowedAt: string | null;
  blockedReasons: string[];
}

function localHour(epochMs: number, offsetMinutes: number): number {
  return new Date(epochMs + offsetMinutes * 60_000).getUTCHours();
}

export function isOvernightHourArt(date: Date, offsetMinutes = ART_UTC_OFFSET_MINUTES): boolean {
  const hour = localHour(date.getTime(), offsetMinutes);
  return hour >= OVERNIGHT_ART_START_HOUR && hour < OVERNIGHT_ART_END_HOUR;
}

function nextDaytimeStartUtcMs(epochMs: number, offsetMinutes: number): number {
  const shifted = new Date(epochMs + offsetMinutes * 60_000);
  const startShifted = Date.UTC(
    shifted.getUTCFullYear(),
    shifted.getUTCMonth(),
    shifted.getUTCDate(),
    OVERNIGHT_ART_END_HOUR,
    0,
    0,
    0,
  );
  return startShifted - offsetMinutes * 60_000;
}

function calendarDayKey(epochMs: number, offsetMinutes: number): string {
  const shifted = new Date(epochMs + offsetMinutes * 60_000);
  const y = shifted.getUTCFullYear();
  const m = String(shifted.getUTCMonth() + 1).padStart(2, '0');
  const d = String(shifted.getUTCDate()).padStart(2, '0');
  return `${y}-${m}-${d}`;
}

function nextLocalMidnightUtcMs(epochMs: number, offsetMinutes: number): number {
  const shifted = new Date(epochMs + offsetMinutes * 60_000);
  const nextMidnightShifted = Date.UTC(
    shifted.getUTCFullYear(),
    shifted.getUTCMonth(),
    shifted.getUTCDate() + 1,
    0,
    0,
    0,
    0,
  );
  return nextMidnightShifted - offsetMinutes * 60_000;
}

export function evaluatePublicationCadence(
  publishedTimestamps: readonly (string | null | undefined)[],
  options?: CadenceEvaluationOptions,
): CadenceEvaluationResult {
  const now = options?.now ?? new Date();
  const nowMs = now.getTime();
  const phase: CadencePhase = options?.phase ?? 'inicial';
  const offsetMinutes = options?.timeZoneOffsetMinutes ?? ART_UTC_OFFSET_MINUTES;
  const minHoursBetween = options?.minHoursBetween ?? MIN_HOURS_BETWEEN_PUBLICATIONS;
  const minQuarantineHours = options?.minQuarantineHours ?? MIN_QUARANTINE_HOURS;
  const recentCorrections7d = Math.max(0, options?.recentCorrections7d ?? 0);
  const hasHighSeverityPublishedError7d = options?.hasHighSeverityPublishedError7d === true;
  const wasDowngraded = options?.wasDowngraded === true;
  const downgradeConfirmedCleared = options?.downgradeConfirmedCleared === true;

  let downgradeActive = false;
  let downgradeReason: string | null = null;
  if (hasHighSeverityPublishedError7d) {
    downgradeActive = true;
    downgradeReason =
      'Regla de bajada automática activa: se registró un error de gravedad alta en una pieza publicada en los últimos 7 días (tope reducido a 1 por día hasta cumplir 7 días sin correcciones y confirmación humana).';
  } else if (recentCorrections7d > DOWNGRADE_CORRECTIONS_THRESHOLD) {
    downgradeActive = true;
    downgradeReason =
      `Regla de bajada automática activa: se registraron ${recentCorrections7d} correcciones en los últimos 7 días (> 1); el ritmo queda limitado a 1 por día hasta cumplir 7 días sin correcciones y confirmación humana.`;
  } else if (wasDowngraded && !downgradeConfirmedCleared) {
    downgradeActive = true;
    downgradeReason =
      'Regla de bajada automática pendiente de confirmación humana: el tope permanece en 1 por día hasta confirmar el cierre de 7 días sin correcciones.';
  }

  // Fase 13: sube a 2/día solo si no hubo correcciones en 7 días.
  const canUseTarget2PerDay = phase === 'objetivo' && recentCorrections7d === 0 && !downgradeActive;
  const baseMaxPerDay =
    options?.maxPerDay ?? (canUseTarget2PerDay ? TARGET_MAX_PER_DAY : INITIAL_PHASE_MAX_PER_DAY);
  const effectiveMaxPerDay = downgradeActive ? Math.min(baseMaxPerDay, 1) : baseMaxPerDay;

  const validTimestampsMs = publishedTimestamps
    .map((raw) => (typeof raw === 'string' && raw.trim() ? Date.parse(raw) : Number.NaN))
    .filter((ms) => !Number.isNaN(ms) && ms <= nowMs)
    .sort((a, b) => b - a);

  const weekCutoffMs = nowMs - CADENCE_WEEK_WINDOW_DAYS * 24 * 60 * 60 * 1000;
  const recentWeekMs = validTimestampsMs.filter((ms) => ms >= weekCutoffMs);
  const publishedInLast7Days = recentWeekMs.length;

  const todayKey = calendarDayKey(nowMs, offsetMinutes);
  const todayMs = validTimestampsMs.filter((ms) => calendarDayKey(ms, offsetMinutes) === todayKey);
  const publishedTodayArt = todayMs.length;

  const latestMs = validTimestampsMs[0] ?? null;
  const hoursSinceLastPublication =
    latestMs !== null ? Math.round(((nowMs - latestMs) / 3_600_000) * 100) / 100 : null;

  const artHour = localHour(nowMs, offsetMinutes);
  const isOvernightArt = artHour >= OVERNIGHT_ART_START_HOUR && artHour < OVERNIGHT_ART_END_HOUR;

  const blockedReasons: string[] = [];
  let nextAllowedAtMs: number | null = null;

  // 0. Bloqueo de madrugada ART (Fase 13: nunca se publica de madrugada, 00:00–07:59 ART).
  if (options?.enforceArtPublishHours === true && isOvernightArt) {
    const morningMs = nextDaytimeStartUtcMs(nowMs, offsetMinutes);
    nextAllowedAtMs = Math.max(nextAllowedAtMs ?? 0, morningMs);
    blockedReasons.push(
      `Regla horaria (Fase 13): nunca se publica de madrugada (son las ${String(artHour).padStart(2, '0')}:xx ART; ventanas fijas recomendadas: 12:00 y 18:00 ART).`,
    );
  }

  // 1. Separación mínima entre publicaciones (>= 4 horas; nunca dos en simultáneo ni en lote).
  if (latestMs !== null && nowMs - latestMs < minHoursBetween * 3_600_000) {
    const elapsedMs = nowMs - latestMs;
    const elapsedMinutes = Math.max(1, Math.round(elapsedMs / 60_000));
    const waitLabel = elapsedMinutes < 60 ? `${elapsedMinutes} minutos` : `${(elapsedMs / 3_600_000).toFixed(1)} horas`;
    const slotMs = latestMs + minHoursBetween * 3_600_000;
    nextAllowedAtMs = Math.max(nextAllowedAtMs ?? 0, slotMs);
    blockedReasons.push(
      `Regla de separación mínima: deben pasar al menos ${minHoursBetween} horas entre publicaciones y la última fue hace ${waitLabel} (próxima ventana: ${new Date(slotMs).toISOString()}).`,
    );
  }

  // 2. Cupo diario en ART (1/día en fase inicial o bajo bajada automática; hasta 2/día en fase objetivo sin correcciones).
  if (publishedTodayArt >= effectiveMaxPerDay) {
    const nextDayMs = nextLocalMidnightUtcMs(nowMs, offsetMinutes);
    nextAllowedAtMs = Math.max(nextAllowedAtMs ?? 0, nextDayMs);
    const motivoTope = downgradeActive
      ? 'bajada automática activa (máximo 1 por día)'
      : phase === 'inicial'
        ? 'fase inicial de 2 semanas (máximo 1 por día)'
        : recentCorrections7d > 0
          ? 'hubo correcciones en los últimos 7 días (máximo 1 por día hasta cumplir 7 días limpios)'
          : `máximo ${effectiveMaxPerDay} por día en horarios 12:00 y 18:00 ART`;
    blockedReasons.push(
      `Regla de cupo diario: ya hay ${publishedTodayArt} publicación(es) hoy en horario ART (${motivoTope}).`,
    );
  }

  // 3. Cuarentena mínima de 3 horas entre borrador final y publicación.
  let quarantineElapsedHours: number | null = null;
  let quarantinePassed = true;
  if (typeof options?.draftReadyAt === 'string' && options.draftReadyAt.trim()) {
    const readyMs = Date.parse(options.draftReadyAt);
    if (!Number.isNaN(readyMs)) {
      const elapsedMs = Math.max(0, nowMs - readyMs);
      quarantineElapsedHours = Math.round((elapsedMs / 3_600_000) * 100) / 100;
      if (elapsedMs < minQuarantineHours * 3_600_000) {
        quarantinePassed = false;
        const releaseMs = readyMs + minQuarantineHours * 3_600_000;
        nextAllowedAtMs = Math.max(nextAllowedAtMs ?? 0, releaseMs);
        const remainingMinutes = Math.max(1, Math.ceil((releaseMs - nowMs) / 60_000));
        blockedReasons.push(
          `Regla de cuarentena mínima: deben transcurrir al menos ${minQuarantineHours} horas entre el borrador final y la publicación (faltan ${remainingMinutes} minutos; habilitado desde ${new Date(releaseMs).toISOString()}). Antes de publicar, reabrí la pieza y el documento primario.`,
        );
      }
    }
  }

  // 4. Tope semanal opcional solo si el invocador lo fija explícitamente.
  if (typeof options?.maxPerWeek === 'number' && publishedInLast7Days >= options.maxPerWeek) {
    const oldestRelevant = recentWeekMs[options.maxPerWeek - 1];
    if (oldestRelevant !== undefined) {
      const slotMs = oldestRelevant + CADENCE_WEEK_WINDOW_DAYS * 24 * 60 * 60 * 1000;
      nextAllowedAtMs = Math.max(nextAllowedAtMs ?? 0, slotMs);
    }
    blockedReasons.push(
      `Regla de ritmo semanal: ya hay ${publishedInLast7Days} publicaciones en los últimos ${CADENCE_WEEK_WINDOW_DAYS} días (máximo ${options.maxPerWeek} por semana).`,
    );
  }

  return {
    allowed: blockedReasons.length === 0,
    phase,
    effectiveMaxPerDay,
    downgradeActive,
    downgradeReason,
    publishedTodayArt,
    publishedInLast7Days,
    hoursSinceLastPublication,
    quarantineElapsedHours,
    quarantinePassed,
    artHour,
    isOvernightArt,
    recommendedSlotsArt: FIXED_SLOTS_ART,
    nextAllowedAt: nextAllowedAtMs !== null ? new Date(nextAllowedAtMs).toISOString() : null,
    blockedReasons,
  };
}

