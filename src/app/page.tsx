import type { Metadata } from 'next';
import Link from 'next/link';
import { ContrastBadge } from '@/components/ContrastBadge';
import { NewsletterSubscribeForm } from '@/components/NewsletterSubscribeForm';
import { BreadcrumbJsonLd } from '@/components/StructuredData';
import { ADS_ENABLED } from '@/lib/ads';
import { SITE_META_DESCRIPTION, SITE_TITLE_DEFAULT } from '@/lib/seo-config';
import {
  buildMetaDescription,
  formatReportDate,
  hasVerifiedHumanReview,
  hasVerifiedOmissions,
  hasVerifiedPrimarySources,
  listPublishedInformes,
  partitionReportSources,
  readingMinutes,
  reportExcerpt,
} from '@/lib/public-reports';

export const dynamic = 'force-dynamic';

export const metadata: Metadata = {
  description: buildMetaDescription(SITE_META_DESCRIPTION, ''),
  alternates: { canonical: '/' },
  openGraph: {
    type: 'website',
    locale: 'es_AR',
    siteName: 'El Irónico',
    url: '/',
    title: SITE_TITLE_DEFAULT,
    description: SITE_META_DESCRIPTION,
    images: [{ url: '/opengraph-image', width: 1200, height: 630, alt: SITE_TITLE_DEFAULT }],
  },
};

const criticalQuestions = [
  { title: '¿Quién habla y quién falta?', detail: 'Identifico qué voces oficiales o sectoriales dominan el relato y qué actores afectados quedaron sin réplica.' },
  { title: '¿Qué es dato y qué es interpretación?', detail: 'Separo hechos documentados en registros públicos de adjetivos, conjeturas o encuadres opinativos.' },
  { title: '¿Qué contexto le falta a la cifra?', detail: 'Busco unidad, período, fuente primaria y base comparativa antes de aceptar un número como concluyente.' },
  { title: '¿Qué quedó fuera del titular?', detail: 'Contrasto el impacto del título con las salvedades, límites y matices del documento original.' },
  { title: '¿Cómo se atribuye cada afirmación?', detail: 'Cada punto relevante tiene que remitir a un documento consultable, nunca a trascendidos anónimos sin respaldo.' },
];

export default async function HomePage() {
  const reports = await listPublishedInformes(6);
  const lead = reports[0] ?? null;
  const archive = reports.slice(1);
  const frontIndexItems = reports.slice(1, 4);
  const leadPartition = lead ? partitionReportSources(lead.sources) : null;
  const leadVerified = lead ? hasVerifiedPrimarySources(lead) && hasVerifiedHumanReview(lead) : false;
  const leadPrimary = leadPartition?.primarySources ?? [];
  const leadCoverage = leadPartition?.coverageSources ?? [];
  const leadComparePrimary = leadPrimary[0] ?? null;

  return <>
    <BreadcrumbJsonLd items={[{ name: 'Inicio', path: '/' }]} />
    <div className="edition-bar">
      <span>{lead ? (leadVerified ? 'CONTRASTADO CON FUENTES PRIMARIAS · IA DECLARADA' : 'EDICIÓN DIGITAL · INFORMES PUBLICADOS') : 'EDICIÓN EN PREPARACIÓN · SIN INFORMES PUBLICADOS'}</span>
      <span>{reports.length > 0 ? `${reports.length} ${reports.length === 1 ? 'INFORME EN PORTADA' : 'INFORMES EN PORTADA'}` : 'ARCHIVO EDITORIAL'}</span>
    </div>

    {/* 1. Hero */}
    <section className="home-hero" aria-labelledby="home-title">
      <div className="hero-copy">
        <p className="eyebrow">Lectura de contraste</p>
        <h1 id="home-title">Mirar cómo se <em>cuenta</em> la noticia.</h1>
        <p className="hero-lead">Soy un lector, no un periodista. Comparo lo que dicen las noticias con los documentos oficiales —decretos, resoluciones, estadísticas— y muestro todo lo que miré para que lo compruebes vos.</p>
        <ul className="hero-chips" aria-label="Cómo se hace El Irónico">
          <li>Hecho por un lector</li>
          <li>Con ayuda de IA, a la vista</li>
          <li>Fuentes enlazadas</li>
        </ul>
        <div className="hero-actions">
          <Link className="button button-dark" href="/informes">Explorar informes <span aria-hidden="true">→</span></Link>
          <Link className="button button-outline" href="/metodologia">Cómo lo hago</Link>
        </div>

        {frontIndexItems.length > 0 && (
          <div className="front-briefs" aria-label="Índice rápido de esta edición">
            <p className="front-briefs-heading">En esta edición</p>
            <ul className="front-briefs-list">
              {frontIndexItems.map((brief) => {
                const briefParts = partitionReportSources(brief.sources);
                const outletName = briefParts.coverageSources[0]?.outlet || 'Contraste con documentos';
                return (
                  <li key={brief.id}>
                    <span className="front-brief-kicker">
                      {brief.formato === 'nota_breve' ? 'Nota breve' : 'Informe'} · {outletName}
                    </span>
                    <Link href={`/informes/${brief.slug}`}>{brief.title}</Link>
                  </li>
                );
              })}
            </ul>
          </div>
        )}
      </div>

      {lead ? (
        <article className="lead-story-card" aria-label="Último informe publicado">
          <div className="lead-story-meta">
            <ContrastBadge
              verified={leadVerified}
              fallbackLabel={lead.formato === 'nota_breve' ? 'Nota breve' : 'Informe'}
            />
            <span>{formatReportDate(lead.publishedAt)} · {readingMinutes(lead.wordCount)} min</span>
          </div>
          <h2><Link href={`/informes/${lead.slug}`}>{lead.title}</Link></h2>
          <p className="lead-story-standfirst">{lead.bajada || reportExcerpt(lead.reportText, 250)}</p>
          <div className="lead-sources-ledger">
            {leadPrimary.length > 0 && (
              <div className="lead-sources">
                <span>{leadPrimary.length} {leadPrimary.length === 1 ? 'fuente primaria consultada' : 'fuentes primarias consultadas'}:</span>
                <small>{leadPrimary.map((source) => source.outlet).join(' · ')}</small>
              </div>
            )}
            {leadCoverage.length > 0 && (
              <div className="lead-sources">
                <span>Cobertura analizada:</span>
                <small>{leadCoverage.map((source) => source.outlet).join(' · ')}</small>
              </div>
            )}
          </div>
          <Link className="text-link" href={`/informes/${lead.slug}`}>Leer análisis completo <span aria-hidden="true">→</span></Link>
        </article>
      ) : (
        <aside className="lead-story-card lead-story-empty" aria-label="Estado editorial">
          <div className="lead-story-meta">
            <span className="lead-badge">Archivo en curso</span>
            <span>Revisión personal previa</span>
          </div>
          <h2>Primero, el documento a la vista. Después, portada.</h2>
          <p className="lead-story-standfirst">Aún no hay informes publicados en esta edición. Cada pieza se contrasta con documentos oficiales y la reviso en persona antes de publicarla.</p>
          <Link className="text-link" href="/metodologia">Ver cómo lo hago <span aria-hidden="true">→</span></Link>
        </aside>
      )}
    </section>

    {/* 2. Editorial principle */}
    <section className="statement-block" aria-labelledby="statement-title">
      <p className="eyebrow">Principio editorial</p>
      <h2 id="statement-title">Antes de creerle al titular,<br /><span>mirá el documento.</span></h2>
      <p className="statement-note">Comparo notas públicas con actas, boletines y registros oficiales. No republico artículos ajenos ni escondo las fuentes.</p>
    </section>

    {/* 3. Report */}
    <section className="content-section reports-section" aria-labelledby="report-title">
      <div className="section-heading">
        <div>
          <p className="eyebrow">Últimos informes</p>
          <h2 id="report-title">Informes publicados</h2>
        </div>
        <Link className="section-link" href="/informes">Ver archivo completo →</Link>
      </div>

      {reports.length > 0 ? (
        <div className="front-reports-grid">
          {(archive.length > 0 ? archive : [lead!]).map((item) => {
            const parts = partitionReportSources(item.sources);
            const itemVerified = hasVerifiedPrimarySources(item) && hasVerifiedHumanReview(item);
            const partsLabel = [
              parts.primarySources.length > 0 ? `${parts.primarySources.length} ${parts.primarySources.length === 1 ? 'fuente primaria' : 'fuentes primarias'}` : null,
              parts.coverageSources.length > 0 ? `${parts.coverageSources.length} cobertura analizada` : null,
            ].filter(Boolean).join(' · ') || 'Sin fuentes adjuntas';
            return (
              <article className="report-list-card" key={item.id}>
                <div className="lead-story-meta">
                  <ContrastBadge
                    verified={itemVerified}
                    compact
                    fallbackLabel={item.formato === 'nota_breve' ? 'Nota breve · Contraste con documentos' : 'Informe · Contraste con documentos'}
                  />
                  <span>{formatReportDate(item.publishedAt)} · {readingMinutes(item.wordCount)} min</span>
                </div>
                <h3><Link href={`/informes/${item.slug}`}>{item.title}</Link></h3>
                <p>{item.bajada || reportExcerpt(item.reportText, 190)}</p>
                <div className="report-card-foot">
                  <span className="report-card-sources">{partsLabel}</span>
                  <Link className="text-link" href={`/informes/${item.slug}`}>Leer informe <span aria-hidden="true">→</span></Link>
                </div>
              </article>
            );
          })}
        </div>
      ) : (
        <div className="notice-card" role="status">
          <b>Aún no hay informes publicados.</b> Cuando un informe termine de contrastarse con sus documentos y lo apruebe en persona, aparecerá listado aquí con sus fuentes originales.
        </div>
      )}
    </section>

    {/* 4. Latest compare */}
    <section className="compare-section" aria-labelledby="compare-title">
      <div className="section-heading">
        <div>
          <p className="eyebrow">{lead?.comparisonText ? 'Contraste del último informe' : 'Estructura de contraste'}</p>
          <h2 id="compare-title">Documentos oficiales frente<br />al encuadre público.</h2>
        </div>
        <span className="section-index">CONTRASTE</span>
      </div>
      <div className="compare-card">
        <div className="compare-side">
          <span className="compare-label">DOCUMENTO CONSULTADO</span>
          <h3>{leadComparePrimary ? leadComparePrimary.outlet : 'Registro oficial o documento base'}</h3>
          <p>{leadComparePrimary ? `Documento consultado: ${leadComparePrimary.tituloCorto || leadComparePrimary.url}. Solo se acreditan los hechos comprobables en la fuente original.` : 'Documentación pública, actas, datos oficiales y resoluciones consultadas directamente antes de redactar.'}</p>
        </div>
        <div className="compare-divider" aria-hidden="true"><span>↔</span></div>
        <div className="compare-side compare-side-accent">
          {lead && hasVerifiedOmissions(lead) ? (
            <>
              <span className="compare-label">QUÉ QUEDÓ AFUERA</span>
              <h3>{lead.title}</h3>
              <p>{lead.omisionesVerificadas?.length ? lead.omisionesVerificadas.join(' · ') : lead.queFalta}</p>
            </>
          ) : (
            <>
              <span className="compare-label">CONTRASTE DOCUMENTAL</span>
              <h3>{lead ? lead.title : 'Qué enfatiza y qué respalda el documento'}</h3>
              <p>{lead?.bajada || lead?.comparisonText || 'Examino si los titulares y narrativas respetan los límites del documento o extrapolan conclusiones no acreditadas.'}</p>
            </>
          )}
        </div>
      </div>
      <p className="small-note">No copio ni republico notas de terceros; contrasto afirmaciones con documentos oficiales enlazados.</p>
    </section>

    {/* 5. Qué es / Qué no es + Desde dónde miro */}
    <section className="content-section identity-section" aria-labelledby="identity-title">
      <div className="section-heading">
        <div>
          <p className="eyebrow">Transparencia</p>
          <h2 id="identity-title">Qué es, qué no es<br />y desde dónde miro.</h2>
        </div>
        <Link className="section-link" href="/sobre">Sobre El Irónico →</Link>
      </div>
      <div className="identity-grid">
        <article className="pillar-card">
          <span className="change-mark">01</span>
          <h3>Qué es</h3>
          <p>Una lectura crítica y personal de cómo se cuentan las noticias. Un contraste con documentos oficiales. Un proyecto abierto a correcciones.</p>
        </article>
        <article className="pillar-card">
          <span className="change-mark">02</span>
          <h3>Qué no es</h3>
          <p>No es un medio de noticias ni periodismo profesional. No es asesoramiento legal, económico ni médico. No es una verdad cerrada: me puedo equivocar.</p>
        </article>
        <article className="pillar-card">
          <span className="change-mark">03</span>
          <h3>Desde dónde miro</h3>
          <p>Tengo una mirada propia y la declaro. Aplico el mismo método a todos los medios y muestro las fuentes para que puedas contradecirme.</p>
        </article>
      </div>
    </section>

    {/* 6. Five critical questions */}
    <section className="content-section top-five" aria-labelledby="top-five-title">
      <div className="section-heading">
        <div>
          <p className="eyebrow">Criterios de lectura crítica</p>
          <h2 id="top-five-title">Cinco preguntas antes<br />de dar por bueno un titular.</h2>
        </div>
        <span className="section-index">MÉTODO</span>
      </div>
      <ol className="question-cards">
        {criticalQuestions.map((item, index) => (
          <li className="question-card" key={item.title}>
            <span className="list-number">0{index + 1}</span>
            <h3>{item.title}</h3>
            <p>{item.detail}</p>
          </li>
        ))}
      </ol>
    </section>

    {/* 7. Transparency pillars */}
    <section className="content-section changes-section" aria-labelledby="changes-title">
      <div className="section-heading">
        <div>
          <p className="eyebrow">Estándar de transparencia</p>
          <h2 id="changes-title">Trazabilidad y correcciones<br />a la vista.</h2>
        </div>
        <Link className="section-link" href="/correcciones">Ver Correcciones →</Link>
      </div>
      <div className="pillars-grid">
        <article className="pillar-card">
          <span className="change-mark">01</span>
          <h3>Fuentes a la vista</h3>
          <p>Cada informe publicado enlaza directamente a los documentos oficiales consultados y declara qué no pude comprobar.</p>
        </article>
        <article className="pillar-card">
          <span className="change-mark">02</span>
          <h3>Revisión personal antes de publicar</h3>
          <p>Cada informe lo revisa y lo aprueba una persona antes de publicarse.</p>
        </article>
        <article className="pillar-card">
          <span className="change-mark">03</span>
          <h3>Correcciones visibles</h3>
          <p>Cuando un informe tiene un error factual, dejo constancia en Correcciones y muestro qué cambió y por qué.</p>
        </article>
      </div>
    </section>

    {/* 8. Newsletter */}
    <section className="newsletter-band" aria-labelledby="newsletter-title">
      <div>
        <p className="eyebrow">Newsletter</p>
        <h2 id="newsletter-title">Una lectura que<br />no llega apurada.</h2>
        <p>Un correo cuando hay informes nuevos, con las fuentes consultadas. Sin spam, baja en un clic.</p>
      </div>
      <NewsletterSubscribeForm variant="band" />
    </section>

    {/* 9. How I work */}
    <section className="content-section measurement-section" aria-labelledby="measurement-title">
      <div className="measurement-intro">
        <p className="eyebrow">Cómo trabajo</p>
        <h2 id="measurement-title">Cada lectura<br /><em>deja sus huellas.</em></h2>
        <p>Explico qué observo, qué documento consulté y dónde terminan mis conclusiones. Uso inteligencia artificial como ayuda y lo declaro abiertamente.</p>
        <Link className="text-link" href="/metodologia">Leer metodología completa <span aria-hidden="true">→</span></Link>
      </div>
      <div className="measurement-steps">
        <div><b>01</b><span>Elijo una nota con datos que se puedan comprobar.</span></div>
        <div><b>02</b><span>Busco el documento original y lo leo completo.</span></div>
        <div><b>03</b><span>La IA me ayuda a leer, calcular y armar un borrador; yo reviso, ajusto y decido.</span></div>
        <div><b>04</b><span>Publico con las fuentes y las correcciones a la vista.</span></div>
      </div>
      <aside className="ad-slot" aria-label="Espacio publicitario reservado">
        <span>{ADS_ENABLED ? 'Publicidad' : 'Espacio publicitario reservado · anuncios desactivados'}</span>
      </aside>
    </section>
  </>;
}
