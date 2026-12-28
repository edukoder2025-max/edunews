import type { Metadata } from 'next';
import Link from 'next/link';
import { notFound } from 'next/navigation';
import { ContrastBadge } from '@/components/ContrastBadge';
import { CorrectionNotice } from '@/components/CorrectionNotice';
import { SupportCallout } from '@/components/GoogleContribution';
import { BreadcrumbJsonLd, DemoArticleJsonLd, PublishedArticleJsonLd } from '@/components/StructuredData';
import { demoBadge } from '@/lib/demo-content';
import { listPublishedCorrectionsForInforme } from '@/lib/public-corrections';
import {
  buildMetaDescription,
  formatReportDate,
  formatShortDate,
  generoPiezaLabel,
  getPublishedInformeBySlug,
  hasAccessibleKeyDocuments,
  hasVerifiedHumanReview,
  hasVerifiedOmissions,
  hasVerifiedPrimarySources,
  listPublishedInformes,
  partitionReportSources,
  publicGeneroLabel,
  readingMinutes,
  reportExcerpt,
} from '@/lib/public-reports';
import { esNombreRevisorHumano, sourceClassLabel } from '@/lib/editorial-schemas';
import { resolveEditorialOwnerName } from '@/lib/seo-config';

import { getGoogleSwgPublicationId } from '@/lib/google-donations';
export const dynamic = 'force-dynamic';

type Props = { params: Promise<{ fecha: string }> };
function validDate(value: string) {
  return /^\d{4}-\d{2}-\d{2}$/.test(value)
    && !Number.isNaN(Date.parse(`${value}T00:00:00Z`))
    && new Date(`${value}T00:00:00Z`).toISOString().slice(0, 10) === value;
}

export async function generateMetadata({ params }: Props): Promise<Metadata> {
  const { fecha } = await params;
  const published = await getPublishedInformeBySlug(fecha);
  if (published) {
    const description = buildMetaDescription(published.metaDescripcion || published.bajada, published.reportText, 155);
    return {
      title: published.title,
      description,
      alternates: { canonical: `/informes/${published.slug}` },
      openGraph: {
        type: 'article',
        title: published.title,
        description,
        publishedTime: published.publishedAt,
        images: [{ url: `/informes/${published.slug}/opengraph-image`, width: 1200, height: 630, alt: published.title }],
      },
      twitter: {
        card: 'summary_large_image',
        title: published.title,
        description,
        images: [`/informes/${published.slug}/opengraph-image`],
      },
    };
  }
  return {
    title: `Informe · ${fecha}`,
    description: 'Plantilla de demostración sobre la estructura editorial prevista para El Irónico.',
    robots: { index: false, follow: false, noarchive: true },
    alternates: { canonical: `/informes/${fecha}` },
    openGraph: { type: 'article', images: [{ url: `/informes/${fecha}/opengraph-image`, width: 1200, height: 630, alt: `El Irónico · plantilla de informe ${fecha}` }] },
    twitter: { card: 'summary_large_image', images: [`/informes/${fecha}/opengraph-image`] },
  };
}

export default async function ReportPage({ params }: Props) {
  const { fecha } = await params;
  const published = await getPublishedInformeBySlug(fecha);
  if (published) {
    const path = `/informes/${published.slug}`;
    const description = buildMetaDescription(published.bajada, published.reportText, 155);
    const { primarySources, coverageSources } = partitionReportSources(published.sources);
    const primaryCoverage = coverageSources[0] ?? null;
    const showOmissionsSection = hasVerifiedOmissions(published);
    const primaryVerified = hasVerifiedPrimarySources(published);
    const humanReviewed = hasVerifiedHumanReview(published);
    const isVerifiedBadge = primaryVerified && humanReviewed;
    const formatoLabel = published.formato === 'nota_breve'
      ? 'Nota breve'
      : (isVerifiedBadge ? 'Contrastado con fuentes primarias' : 'Informe');
    const generoLabel = publicGeneroLabel(published.genero);
    const piezaLabel = generoPiezaLabel(published.generoPieza);
    const ownerName = resolveEditorialOwnerName();
    const [corrections, recentReports] = await Promise.all([
      listPublishedCorrectionsForInforme(published.id),
      listPublishedInformes(6),
    ]);
    const relatedReports = recentReports.filter((item) => item.slug !== published.slug).slice(0, 3);
    const latestCorrectionDate = corrections[0]?.fecha;
    const sourceCountLabel = [
      primarySources.length > 0 ? `${primarySources.length} ${primarySources.length === 1 ? 'fuente primaria' : 'fuentes primarias'}` : null,
      coverageSources.length > 0 ? `${coverageSources.length} cobertura analizada` : null,
    ].filter(Boolean).join(' · ') || 'Sin fuentes adjuntas';

    return <>
      <BreadcrumbJsonLd items={[{ name: 'Inicio', path: '/' }, { name: 'Informes', path: '/informes' }, { name: published.title, path }]} />
      <PublishedArticleJsonLd
        headline={published.title}
        description={description}
        path={path}
        publishedAt={published.publishedAt}
        modifiedAt={latestCorrectionDate}
      />
      <article className="page-wrap article-wrap">
        <p className="article-crumb"><Link href="/">INICIO</Link> / <Link href="/informes">INFORMES</Link> / {formatoLabel.toUpperCase()}</p>
        <header className="article-header">
          <div className="lead-story-meta">
            <ContrastBadge
              verified={isVerifiedBadge}
              fallbackLabel={published.formato === 'nota_breve' ? 'Nota breve' : 'Informe'}
            />
            {(generoLabel || piezaLabel) && (
              <span className="article-genre-tag">{[generoLabel, piezaLabel].filter(Boolean).join(' · ')}</span>
            )}
            <span>{formatReportDate(published.publishedAt)} · {readingMinutes(published.wordCount)} min de lectura · {sourceCountLabel}</span>
          </div>
          <h1>{published.title}</h1>
          {published.bajada && <p className="article-bajada">{published.bajada}</p>}
          <CorrectionNotice corrections={corrections} />
          <div className="article-dateline-strip">
            <span>{esNombreRevisorHumano(published.editor) ? `Por ${published.editor}` : `Revisado por ${ownerName}`}</span>
            <span>{formatReportDate(published.publishedAt)}</span>
            <span>{sourceCountLabel}</span>
          </div>
          {(published.titularAnalizado || primaryCoverage) && (
            <p className="article-analyzed-title">
              Pieza analizada ({primaryCoverage ? `${primaryCoverage.outlet}${primaryCoverage.fechaDocumento ? ` · ${formatShortDate(primaryCoverage.fechaDocumento)}` : ''}` : (generoLabel ?? 'cobertura')}):{' '}
              {primaryCoverage ? (
                <a href={primaryCoverage.url} target="_blank" rel="noreferrer noopener" className="source-link">
                  {published.titularAnalizado || primaryCoverage.tituloCorto || primaryCoverage.url}
                </a>
              ) : (
                <span>{published.titularAnalizado}</span>
              )}
            </p>
          )}
        </header>
        <div className="prose published-article">
          {published.parrafos.map((paragraph, index) => <p key={index}>{paragraph}</p>)}

          {published.tablaContraste.length > 0 && (
            <section className="report-template" aria-label="Tabla de contraste rápido">
              <p className="template-label">CUADRO DE CONTRASTE RÁPIDO</p>
              <div className="contrast-table-wrap">
                <table className="contrast-table">
                  <thead>
                    <tr>
                      <th>Dimensión</th>
                      <th>Qué plantea la pieza</th>
                      <th>Qué dice el documento</th>
                    </tr>
                  </thead>
                  <tbody>
                    {published.tablaContraste.map((row, idx) => (
                      <tr key={idx}>
                        <td><strong>{row.dimension}</strong></td>
                        <td>{row.lo_que_dice_el_medio}</td>
                        <td>{row.evidencia}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </section>
          )}

          {showOmissionsSection && (
            <aside className="article-callout" aria-label="Qué quedó afuera">
              <p className="template-label">QUÉ QUEDÓ AFUERA</p>
              {published.omisionesVerificadas && published.omisionesVerificadas.length > 0 ? (
                <ul>
                  {published.omisionesVerificadas.map((item, idx) => (
                    <li key={idx}>{item}</li>
                  ))}
                </ul>
              ) : (
                <p>{published.queFalta}</p>
              )}
            </aside>
          )}

          {published.comparisonText && (
            <aside className="article-callout">
              <p className="template-label">CONTRASTE · EVIDENCIA VS. ENCUADRE</p>
              <p>{published.comparisonText}</p>
            </aside>
          )}

          {published.sources.length > 0 && (
            <section className="report-template" aria-label="Ficha de fuentes">
              <p className="template-label">FICHA DE FUENTES</p>
              {primarySources.length === 0 && (
                <p className="small-note" style={{ marginTop: 0, marginBottom: 14 }}>
                  Esta pieza no adjunta fuentes primarias externas acreditadas.
                </p>
              )}
              {published.discoveryAttribution && (
                <p className="small-note" style={{ marginTop: 0, marginBottom: 14 }}>
                  Monitoreo y descubrimiento de cobertura vía{' '}
                  <a href={published.discoveryAttribution.url} target="_blank" rel="noreferrer noopener" className="source-link">
                    {published.discoveryAttribution.name}
                  </a>.
                </p>
              )}
              <ul className="sources-list">
                {published.sources.map((source) => (
                  <li key={source.id}>
                    <div className="source-row-top">
                      <span className={`source-class-badge ${source.clase ?? 'contexto'}`}>{sourceClassLabel(source.clase)}</span>
                      <strong>{source.outlet}</strong>
                    </div>
                    <a href={source.url} target="_blank" rel="noreferrer noopener" className="source-link">
                      {source.tituloCorto || source.url}
                    </a>
                    <span className="source-meta">
                      {source.fechaDocumento ? `Documento: ${formatShortDate(source.fechaDocumento)}` : ''}
                      {source.fechaDocumento && source.revisadaEn ? ' · ' : ''}
                      {source.revisadaEn && esNombreRevisorHumano(source.revisadaPor)
                        ? `Revisada: ${formatShortDate(source.revisadaEn)} por ${source.revisadaPor}`
                        : 'Sin revisión humana nominal acreditada'}
                    </span>
                  </li>
                ))}
              </ul>
            </section>
          )}
          <div className="article-footer-note">
            <p className="method-one-liner">
              {primaryVerified && humanReviewed ? (
                <>Cómo se hizo: lectura de documentos oficiales con ayuda de inteligencia artificial; revisión, redacción final y aprobación por {ownerName}. ¿Encontraste un error? <Link href="/contacto">Escribime</Link> o mirá las <Link href="/correcciones">Correcciones</Link>.</>
              ) : !hasAccessibleKeyDocuments(published) ? (
                <>Un documento o anexo clave no pudo abrirse al hacer este informe; por eso no lleva la etiqueta «Contrastado con fuentes primarias». Mirá la <Link href="/metodologia">Metodología</Link>.</>
              ) : (
                <>Informe publicado sin documento primario consultado o sin revisión personal registrada. Mirá la <Link href="/metodologia">Metodología</Link>.</>
              )}
            </p>
            <p className="article-byline">
              {esNombreRevisorHumano(published.editor) ? <>Firma: <strong>{published.editor}</strong> · </> : null}
              {formatReportDate(published.publishedAt)} · <Link href="/correcciones">Correcciones</Link>
            </p>
          </div>
          <SupportCallout publicationId={getGoogleSwgPublicationId()} />
          {relatedReports.length > 0 && (
            <section className="related-reports" aria-label="Otros informes recientes">
              <h2>Otros informes recientes</h2>
              <div className="related-reports-grid">
                {relatedReports.map((item) => (
                  <article className="related-report-card" key={item.id}>
                    <p className="eyebrow">{formatReportDate(item.publishedAt)}</p>
                    <h3><Link href={`/informes/${item.slug}`}>{item.title}</Link></h3>
                    <p>{item.bajada || reportExcerpt(item.reportText, 120)}</p>
                  </article>
                ))}
              </div>
            </section>
          )}
        </div>
        <p className="small-note"><Link className="text-link" href="/informes">← Volver a todos los informes</Link></p>
      </article>
    </>;
  }

  if (!validDate(fecha)) notFound();
  const path = `/informes/${fecha}`;
  const headline = 'Plantilla de informe · vista de demostración';
  return <><BreadcrumbJsonLd items={[{ name: 'Inicio', path: '/' }, { name: 'Informes', path }, { name: 'Demostración', path }]} /><DemoArticleJsonLd headline={headline} path={path} />
    <article className="page-wrap"><p className="article-crumb"><a href="/">INICIO</a> / INFORMES / PLANTILLA</p><p className="eyebrow">{demoBadge}</p><div className="page-intro"><h1>{headline}</h1><p className="page-lead">No hay ningún informe asociado a esta fecha. Esta página solo ilustra la estructura prevista para una nota.</p></div>
      <div className="report-template"><p className="template-label">BORRADOR DE ESTRUCTURA · NO PUBLICADO</p><h2>Una lectura crítica necesita documentos antes que conclusiones.</h2>
        <div className="template-field"><b>ANÁLISIS PROPIO</b><p>[Espacio para una crítica original basada en fuentes verificables. Sin evidencia revisada, no se formula una conclusión.]</p></div>
        <div className="template-field"><b>REFERENCIA BREVE</b><p>[No hay artículo citado. Una eventual referencia sería breve, necesaria y atribuida; no reproduciría la cobertura.]</p></div>
        <div className="template-field"><b>QUÉ NO PUEDE CONCLUIRSE</b><p>[Límites del material revisado, preguntas abiertas y aspectos que requieren verificación.]</p></div>
        <div className="template-field"><b>TRAZABILIDAD</b><p>Sin cambios editoriales registrados en esta plantilla.</p></div>
      </div>
    </article></>;
}
