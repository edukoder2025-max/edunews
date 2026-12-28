import Link from 'next/link';
import { getLatestCorrectionDate, type PublicCorrectionItem } from '@/lib/public-corrections';
import { formatReportDate } from '@/lib/public-reports';

/** Neutral, visible correction notice shown only when a report has published corrections. */
export function CorrectionNotice({ corrections }: { corrections: readonly PublicCorrectionItem[] }) {
  const latestDate = getLatestCorrectionDate(corrections);
  if (!latestDate || corrections.length === 0) return null;

  const sorted = [...corrections].sort((a, b) => Date.parse(b.fecha) - Date.parse(a.fecha));
  const latest = sorted[0];
  const formatted = formatReportDate(latestDate);
  if (!latest || !formatted) return null;

  return (
    <div className="correction-notice" role="note" aria-label="Aviso de corrección">
      <strong>Corregido el {formatted}</strong>
      <span aria-hidden="true"> · </span>
      <Link href={`/correcciones#corr-${latest.id}`}>Ver detalle en Correcciones</Link>
    </div>
  );
}
