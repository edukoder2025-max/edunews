import type { Metadata } from 'next';
import Link from 'next/link';
import { ContrastBadge } from '@/components/ContrastBadge';
import { BreadcrumbJsonLd } from '@/components/StructuredData';
import { PageIntro } from '@/components/SiteChrome';
import {
  formatReportDate,
  hasVerifiedHumanReview,
  hasVerifiedPrimarySources,
  listPublishedInformes,
  partitionReportSources,
  readingMinutes,
  reportExcerpt,
} from '@/lib/public-reports';

export const dynamic = 'force-dynamic';

export const metadata: Metadata = {
  title: 'Informes',
  description: 'Archivo de informes y notas breves donde comparo noticias con documentos oficiales y muestro todas las fuentes.',
  alternates: { canonical: '/informes' },
  openGraph: {
    type: 'website',
    locale: 'es_AR',
    siteName: 'El Irónico',
    url: '/informes',
    title: 'Informes | El Irónico',
    description: 'Archivo de informes y notas breves donde comparo noticias con documentos oficiales y muestro todas las fuentes.',
    images: [{ url: '/opengraph-image', width: 1200, height: 630, alt: 'Informes | El Irónico' }],
  },
  twitter: {
    card: 'summary_large_image',
    title: 'Informes | El Irónico',
    description: 'Archivo de informes y notas breves donde comparo noticias con documentos oficiales y muestro todas las fuentes.',
    images: ['/opengraph-image'],
  },
};

export default async function ReportsPage() {
  const reports = await listPublishedInformes();
  const [featured, ...rest] = reports;

  return <>
    <BreadcrumbJsonLd items={[{ name: 'Inicio', path: '/' }, { name: 'Informes', path: '/informes' }]} />
    <div className="page-wrap">
      <PageIntro eyebrow="Archivo" title="Archivo de informes." lead="Cada informe y nota breve compara afirmaciones publicadas con documentos oficiales, citas breves y todas las fuentes enlazadas." />
      {featured ? (() => {
        const featuredParts = partitionReportSources(featured.sources);
        const featuredVerified = hasVerifiedPrimarySources(featured) && hasVerifiedHumanReview(featured);
        const featuredSourcesLabel = [
          featuredParts.primarySources.length > 0 ? `${featuredParts.primarySources.length} ${featuredParts.primarySources.length === 1 ? 'fuente primaria' : 'fuentes primarias'}` : null,
          featuredParts.coverageSources.length > 0 ? `${featuredParts.coverageSources.length} cobertura analizada` : null,
        ].filter(Boolean).join(' · ') || 'Sin fuentes adjuntas';
        return (
        <div className="archive-stack">
          <article className="report-list-card report-featured-card">
            <div className="lead-story-meta">
              <ContrastBadge
                verified={featuredVerified}
                fallbackLabel={featured.formato === 'nota_breve' ? 'Nota breve' : 'Informe'}
              />
              <span>{formatReportDate(featured.publishedAt)} · {readingMinutes(featured.wordCount)} min de lectura · {featuredSourcesLabel}</span>
            </div>
            <h2><Link href={`/informes/${featured.slug}`}>{featured.title}</Link></h2>
            <p>{featured.bajada || reportExcerpt(featured.reportText, 320)}</p>
            <Link className="text-link" href={`/informes/${featured.slug}`}>Leer {featured.formato === 'nota_breve' ? 'nota breve' : 'informe completo'} <span aria-hidden="true">→</span></Link>
          </article>

          {rest.length > 0 && (
            <section className="reports-grid" aria-label="Informes anteriores">
              {rest.map((report) => {
                const parts = partitionReportSources(report.sources);
                const reportVerified = hasVerifiedPrimarySources(report) && hasVerifiedHumanReview(report);
                const label = [
                  parts.primarySources.length > 0 ? `${parts.primarySources.length} ${parts.primarySources.length === 1 ? 'fuente primaria' : 'fuentes primarias'}` : null,
                  parts.coverageSources.length > 0 ? `${parts.coverageSources.length} cobertura` : null,
                ].filter(Boolean).join(' · ') || 'Sin fuentes adjuntas';
                return (
                <article className="report-list-card" key={report.id}>
                  <div className="lead-story-meta">
                    <ContrastBadge
                      verified={reportVerified}
                      compact
                      fallbackLabel={report.formato === 'nota_breve' ? 'Nota breve · Contraste con documentos' : 'Informe · Contraste con documentos'}
                    />
                    <span>{formatReportDate(report.publishedAt)} · {readingMinutes(report.wordCount)} min</span>
                  </div>
                  <h3><Link href={`/informes/${report.slug}`}>{report.title}</Link></h3>
                  <p>{report.bajada || reportExcerpt(report.reportText)}</p>
                  <div className="report-card-foot">
                    <span className="report-card-sources">{label}</span>
                    <Link className="text-link" href={`/informes/${report.slug}`}>Leer {report.formato === 'nota_breve' ? 'nota breve' : 'informe completo'} <span aria-hidden="true">→</span></Link>
                  </div>
                </article>
                );
              })}
            </section>
          )}
        </div>
        );
      })() : (
        <div className="notice-card" role="status">
          <b>Aún no hay informes publicados.</b> Todavía no hay piezas disponibles en el archivo público.
        </div>
      )}
      <p className="small-note"><Link className="text-link" href="/metodologia">Ver cómo lo hago <span aria-hidden="true">→</span></Link></p>
    </div>
  </>;
}
