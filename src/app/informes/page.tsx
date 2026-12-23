import type { Metadata } from 'next';
import Link from 'next/link';
import { BreadcrumbJsonLd } from '@/components/StructuredData';
import { PageIntro } from '@/components/SiteChrome';
import { formatReportDate, listPublishedInformes, readingMinutes, reportExcerpt } from '@/lib/public-reports';

export const dynamic = 'force-dynamic';

export const metadata: Metadata = {
  title: 'Informes',
  description: 'Archivo de informes originales y análisis críticos verificados de El Irónico.',
};

export default async function ReportsPage() {
  const reports = await listPublishedInformes();
  const [featured, ...rest] = reports;

  return <>
    <BreadcrumbJsonLd items={[{ name: 'Inicio', path: '/' }, { name: 'Informes', path: '/informes' }]} />
    <div className="page-wrap">
      <PageIntro eyebrow="Archivo editorial" title="Informes verificados." lead="Cada informe ofrece análisis crítico original, delimita qué está probado y enlaza directamente a las fuentes primarias consultadas. No republicamos ni parafraseamos artículos ajenos." />
      {featured ? (
        <div className="archive-stack">
          <article className="report-list-card report-featured-card">
            <div className="lead-story-meta">
              <span className="lead-badge">Más reciente</span>
              <span>{formatReportDate(featured.publishedAt)} · {readingMinutes(featured.wordCount)} min de lectura · {featured.sources.length} {featured.sources.length === 1 ? 'fuente verificada' : 'fuentes verificadas'}</span>
            </div>
            <h2><Link href={`/informes/${featured.slug}`}>{featured.title}</Link></h2>
            <p>{reportExcerpt(featured.reportText, 320)}</p>
            <Link className="text-link" href={`/informes/${featured.slug}`}>Leer informe completo <span aria-hidden="true">→</span></Link>
          </article>

          {rest.length > 0 && (
            <section className="reports-grid" aria-label="Informes anteriores">
              {rest.map((report) => (
                <article className="report-list-card" key={report.id}>
                  <p className="eyebrow">
                    {formatReportDate(report.publishedAt)} · {readingMinutes(report.wordCount)} min · {report.sources.length} {report.sources.length === 1 ? 'fuente' : 'fuentes'}
                  </p>
                  <h3><Link href={`/informes/${report.slug}`}>{report.title}</Link></h3>
                  <p>{reportExcerpt(report.reportText)}</p>
                  <Link className="text-link" href={`/informes/${report.slug}`}>Leer informe completo <span aria-hidden="true">→</span></Link>
                </article>
              ))}
            </section>
          )}
        </div>
      ) : (
        <div className="notice-card" role="status">
          <b>Aún no hay informes publicados.</b> Ningún análisis aparece en el archivo público hasta superar la verificación de fuentes primarias y la revisión editorial humana.
        </div>
      )}
      <p className="small-note"><Link className="text-link" href="/metodologia">Conocer la metodología de análisis <span aria-hidden="true">→</span></Link></p>
    </div>
  </>;
}
