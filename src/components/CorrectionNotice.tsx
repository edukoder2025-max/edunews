import React from 'react';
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

/** Public corrections table (or honest empty state when no corrections are published). */
export function CorrectionsList({ corrections }: { corrections: readonly PublicCorrectionItem[] }) {
  if (corrections.length === 0) {
    return (
      <div className="notice-card" role="status">
        Todavía no hay correcciones registradas.
      </div>
    );
  }

  return (
    <div className="corrections-table-wrap">
      <table className="corrections-table">
        <thead>
          <tr>
            <th>Fecha</th>
            <th>Informe</th>
            <th>Qué cambió y por qué</th>
          </tr>
        </thead>
        <tbody>
          {corrections.map((item) => (
            <tr key={item.id} id={`corr-${item.id}`}>
              <td className="correction-date-cell">{formatReportDate(item.fecha)}</td>
              <td>
                {item.informeSlug ? (
                  <Link href={`/informes/${item.informeSlug}`}>{item.informeTitulo || item.informeSlug}</Link>
                ) : (
                  <span>{item.informeTitulo || 'Informe'}</span>
                )}
              </td>
              <td>{item.nota}</td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}
