/**
 * Control de concentración de cobertura por medio analizado (Regla 3g):
 * ningún medio puede concentrar más del 40 % de los informes publicados en los últimos 30 días.
 */

export const OUTLET_CONCENTRATION_WINDOW_DAYS = 30;
export const OUTLET_CONCENTRATION_MAX_SHARE = 0.4;

export interface PublishedOutletWindowRecord {
  id: string;
  publishedAt: string | null;
  outlets: string[];
}

export interface OutletDistributionEntry {
  medio: string;
  clave: string;
  count: number;
  share: number;
  percentage: number;
  exceedsCap: boolean;
  wouldExceedIfAdded: boolean;
}

export interface OutletConcentrationSummary {
  windowDays: number;
  limit: number;
  totalPublished: number;
  outlets: OutletDistributionEntry[];
  blockedOutlets: string[];
  warnings: string[];
}

export interface ConcentrationEvaluationResult {
  allowed: boolean;
  projectedTotal: number;
  blockedOutlets: Array<{
    medio: string;
    currentCount: number;
    currentShare: number;
    projectedShare: number;
  }>;
  warnings: string[];
}

export function normalizeOutletKey(name: string): string {
  return name
    .toLowerCase()
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/[^a-z0-9]+/g, ' ')
    .trim();
}

function isWithinWindow(publishedAt: string | null, cutoffMs: number): boolean {
  if (!publishedAt) return false;
  const parsed = Date.parse(publishedAt);
  return !Number.isNaN(parsed) && parsed >= cutoffMs;
}

function wouldExceedOnAdd(currentCount: number, currentTotal: number, limit: number): boolean {
  const projectedTotal = currentTotal + 1;
  const projectedShare = (currentCount + 1) / projectedTotal;
  return (currentCount >= 1 || currentTotal >= 2) && projectedShare > limit + 1e-9;
}

export function computeOutletDistribution(
  records: readonly PublishedOutletWindowRecord[],
  options?: { now?: Date; windowDays?: number; limit?: number; excludeId?: string },
): OutletConcentrationSummary {
  const nowMs = (options?.now ?? new Date()).getTime();
  const windowDays = options?.windowDays ?? OUTLET_CONCENTRATION_WINDOW_DAYS;
  const limit = options?.limit ?? OUTLET_CONCENTRATION_MAX_SHARE;
  const cutoffMs = nowMs - windowDays * 24 * 60 * 60 * 1000;

  const recent = records.filter(
    (rec) => rec.id !== options?.excludeId && isWithinWindow(rec.publishedAt, cutoffMs),
  );
  const totalPublished = recent.length;
  const buckets = new Map<string, { medio: string; count: number }>();

  for (const rec of recent) {
    const seenInReport = new Set<string>();
    for (const rawOutlet of rec.outlets) {
      const display = rawOutlet.trim();
      const key = normalizeOutletKey(display);
      if (!key || seenInReport.has(key)) continue;
      seenInReport.add(key);
      const current = buckets.get(key);
      if (current) {
        current.count += 1;
      } else {
        buckets.set(key, { medio: display, count: 1 });
      }
    }
  }

  const outlets: OutletDistributionEntry[] = [...buckets.entries()]
    .map(([clave, data]) => {
      const share = totalPublished > 0 ? data.count / totalPublished : 0;
      const percentage = Math.round(share * 1000) / 10;
      const exceedsCap = totalPublished > 0 && share > limit + 1e-9;
      const wouldExceedIfAdded = wouldExceedOnAdd(data.count, totalPublished, limit);
      return {
        medio: data.medio,
        clave,
        count: data.count,
        share,
        percentage,
        exceedsCap,
        wouldExceedIfAdded,
      };
    })
    .sort((a, b) => (b.count === a.count ? a.medio.localeCompare(b.medio) : b.count - a.count));

  const blockedOutlets = outlets.filter((o) => o.exceedsCap || o.wouldExceedIfAdded).map((o) => o.medio);
  const warnings = outlets
    .filter((o) => o.exceedsCap)
    .map(
      (o) =>
        `Concentración alta en ${o.medio}: ${o.count}/${totalPublished} informes (${o.percentage}% en ${windowDays} días, máximo ${Math.round(limit * 100)}%). Nuevas publicaciones sobre este medio quedan bloqueadas hasta equilibrar.`,
    );

  return {
    windowDays,
    limit,
    totalPublished,
    outlets,
    blockedOutlets,
    warnings,
  };
}

export function evaluatePublicationConcentration(
  records: readonly PublishedOutletWindowRecord[],
  candidateOutlets: readonly string[],
  options?: { now?: Date; windowDays?: number; limit?: number; excludeId?: string },
): ConcentrationEvaluationResult {
  const limit = options?.limit ?? OUTLET_CONCENTRATION_MAX_SHARE;
  const summary = computeOutletDistribution(records, options);
  const projectedTotal = summary.totalPublished + 1;
  const byKey = new Map(summary.outlets.map((o) => [o.clave, o]));

  const seenCandidate = new Set<string>();
  const blockedOutlets: ConcentrationEvaluationResult['blockedOutlets'] = [];
  const warnings: string[] = [...summary.warnings];

  for (const rawOutlet of candidateOutlets) {
    const medio = rawOutlet.trim();
    const key = normalizeOutletKey(medio);
    if (!key || seenCandidate.has(key)) continue;
    seenCandidate.add(key);

    const existing = byKey.get(key);
    const currentCount = existing?.count ?? 0;
    const currentShare = existing?.share ?? 0;
    const projectedShare = (currentCount + 1) / projectedTotal;

    if (wouldExceedOnAdd(currentCount, summary.totalPublished, limit)) {
      blockedOutlets.push({
        medio: existing?.medio ?? medio,
        currentCount,
        currentShare,
        projectedShare,
      });
    }
  }

  return {
    allowed: blockedOutlets.length === 0,
    projectedTotal,
    blockedOutlets,
    warnings,
  };
}
