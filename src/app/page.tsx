import type { Metadata } from 'next';
import Link from 'next/link';
import { NewsletterSubscribeForm } from '@/components/NewsletterSubscribeForm';
import { BreadcrumbJsonLd } from '@/components/StructuredData';
import { ADS_ENABLED } from '@/lib/ads';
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
  description: buildMetaDescription(
    'Portada de El Irónico con informes recientes que contrastan coberturas mediáticas frente a documentos verificables.',
    '',
  ),
};

const criticalQuestions = [
  { title: '¿Quién habla y quién falta?', detail: 'Identificamos qué voces oficiales o sectoriales dominan el relato y qué actores afectados quedaron sin réplica.' },
  { title: '¿Qué es dato y qué es interpretación?', detail: 'Separamos hechos documentados en registros públicos de adjetivos, conjeturas o encuadres opinativos.' },
  { title: '¿Qué contexto le falta a la cifra?', detail: 'Exigimos unidad, período, fuente primaria y base comparativa antes de aceptar un número como concluyente.' },
  { title: '¿Qué quedó fuera del titular?', detail: 'Contrastamos el impacto del título con las salvedades, límites y matices del documento original.' },
  { title: '¿Cómo se atribuye cada afirmación?', detail: 'Cada punto relevante debe remitir a una fuente verificable, nunca a trascendidos anónimos sin respaldo.' },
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
      <span>{lead ? (leadVerified ? 'PRIMERA PLANA · FUENTES PRIMARIAS VERIFICADAS' : 'EDICIÓN DIGITAL · INFORMES PUBLICADOS') : 'EDICIÓN EN PREPARACIÓN · SIN INFORMES PUBLICADOS'}</span>
      <span>{reports.length > 0 ? `${reports.length} ${reports.length === 1 ? 'INFORME EN PORTADA' : 'INFORMES EN PORTADA'}` : 'ARCHIVO EDITORIAL'}</span>
    </div>

    {/* 1. Hero */}
    <section className="home-hero" aria-labelledby="home-title">
      <div className="hero-copy">
        <p className="eyebrow">Primera plana · Periodismo de contraste</p>
        <h1 id="home-title">Mirar cómo se <em>cuenta</em> la noticia.</h1>
        <p className="hero-lead">No alcanza con preguntar qué ocurrió. Examinamos qué documentos sostienen cada afirmación, qué encuadres eligen los medios y qué información clave quedó fuera de cuadro.</p>
        <div className="hero-actions">
          <Link className="button button-dark" href="/informes">Explorar informes <span aria-hidden="true">→</span></Link>
          <Link className="button button-outline" href="/metodologia">Cómo verificamos</Link>
        </div>

        {frontIndexItems.length > 0 && (
          <div className="front-briefs" aria-label="Índice rápido de esta edición">
            <p className="front-briefs-heading">En esta edición</p>
            <ul className="front-briefs-list">
              {frontIndexItems.map((brief) => {
                const briefParts = partitionReportSources(brief.sources);
                const outletName = briefParts.coverageSources[0]?.outlet || 'Cobertura auditada';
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
            <span className="lead-badge">{lead.formato === 'nota_breve' ? 'Nota breve' : (leadVerified ? 'Informe verificado' : 'Informe')}</span>
            <span>{formatReportDate(lead.publishedAt)} · {readingMinutes(lead.wordCount)} min</span>
          </div>
          <h2><Link href={`/informes/${lead.slug}`}>{lead.title}</Link></h2>
          <p className="lead-story-standfirst">{lead.bajada || reportExcerpt(lead.reportText, 250)}</p>
          <div className="lead-sources-ledger">
            {leadPrimary.length > 0 && (
              <div className="lead-sources">
                <span>{leadPrimary.length} {leadPrimary.length === 1 ? 'fuente primaria verificada' : 'fuentes primarias verificadas'}:</span>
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
            <span>Control editorial previo</span>
          </div>
          <h2>Primero, evidencia verificable. Después, portada.</h2>
          <p className="lead-story-standfirst">Aún no hay informes publicados en esta edición. Cada pieza pasa por verificación documental y control editorial previo antes de mostrarse al público.</p>
          <Link className="text-link" href="/metodologia">Leer criterios editoriales <span aria-hidden="true">→</span></Link>
        </aside>
      )}
    </section>

    {/* 2. Exaggerated headline */}
    <section className="statement-block" aria-labelledby="statement-title">
      <p className="eyebrow">Principio editorial</p>
      <h2 id="statement-title">LA NOTICIA NO TERMINA<br /><span>EN EL TITULAR.</span></h2>
      <p className="statement-note">Analizamos el encuadre mediático frente a actas, boletines y registros públicos, sin republicar artículos ajenos ni inventar métricas.</p>
    </section>

    {/* 3. Report */}
    <section className="content-section reports-section" aria-labelledby="report-title">
      <div className="section-heading">
        <div>
          <p className="eyebrow">{reports.length > 0 ? 'Edición impresa y archivo reciente' : 'Archivo de informes'}</p>
          <h2 id="report-title">Informes publicados</h2>
        </div>
        <Link className="section-link" href="/informes">Ver archivo completo →</Link>
      </div>

      {reports.length > 0 ? (
        <div className="front-reports-grid">
          {(archive.length > 0 ? archive : [lead!]).map((item) => {
            const parts = partitionReportSources(item.sources);
            const partsLabel = [
              parts.primarySources.length > 0 ? `${parts.primarySources.length} ${parts.primarySources.length === 1 ? 'fuente primaria' : 'fuentes primarias'}` : null,
              parts.coverageSources.length > 0 ? `${parts.coverageSources.length} cobertura analizada` : null,
            ].filter(Boolean).join(' · ') || 'Sin fuentes adjuntas';
            return (
              <article className="report-list-card" key={item.id}>
                <p className="eyebrow">{item.formato === 'nota_breve' ? 'Nota breve' : 'Informe'} · {formatReportDate(item.publishedAt)} · {readingMinutes(item.wordCount)} min</p>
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
          <b>Aún no hay informes publicados.</b> Cuando un análisis supere los controles editoriales y la validación documental, aparecerá listado aquí con sus fuentes originales.
        </div>
      )}
    </section>

    {/* 4. Latest compare */}
    <section className="compare-section" aria-labelledby="compare-title">
      <div className="section-heading">
        <div>
          <p className="eyebrow">{lead?.comparisonText ? 'Contraste del último informe' : 'Estructura de contraste'}</p>
          <h2 id="compare-title">Evidencia primaria frente<br />al encuadre público.</h2>
        </div>
        <span className="section-index">CONTRASTE</span>
      </div>
      <div className="compare-card">
        <div className="compare-side">
          <span className="compare-label">FUENTE PRIMARIA VERIFICADA</span>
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
              <p>{lead?.bajada || lead?.comparisonText || 'Examinamos si los titulares y narrativas respetan los límites del documento o extrapolan conclusiones no acreditadas.'}</p>
            </>
          )}
        </div>
      </div>
      <p className="small-note">El Irónico no copia ni parafrasea notas de terceros; contrasta afirmaciones con fuentes primarias atribuibles.</p>
    </section>

    {/* 5. Weekly top five */}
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

    {/* 6. Three latest changes */}
    <section className="content-section changes-section" aria-labelledby="changes-title">
      <div className="section-heading">
        <div>
          <p className="eyebrow">Estándar de transparencia</p>
          <h2 id="changes-title">Trazabilidad y correcciones<br />a la vista.</h2>
        </div>
        <Link className="section-link" href="/correcciones">Política de correcciones →</Link>
      </div>
      <div className="pillars-grid">
        <article className="pillar-card">
          <span className="change-mark">01</span>
          <h3>Fuentes verificables</h3>
          <p>Cada informe publicado enlaza directamente a las fuentes primarias consultadas y declara explícitamente qué no pudo comprobarse.</p>
        </article>
        <article className="pillar-card">
          <span className="change-mark">02</span>
          <h3>Control humano obligatorio</h3>
          <p>Ninguna pieza se publica automáticamente. Todo borrador exige lectura, contraste y aprobación editorial explícita.</p>
        </article>
        <article className="pillar-card">
          <span className="change-mark">03</span>
          <h3>Correcciones visibles</h3>
          <p>Cuando un informe requiere rectificación o actualización factual, el cambio se documenta de forma transparente.</p>
        </article>
      </div>
    </section>

    {/* 7. Newsletter */}
    <section className="newsletter-band" aria-labelledby="newsletter-title">
      <div>
        <p className="eyebrow">Newsletter editorial</p>
        <h2 id="newsletter-title">Una lectura que<br />no llega apurada.</h2>
        <p>Recibí cada informe nuevo con enlace directo a las fuentes consultadas. Solo enviamos correos cuando hay publicaciones nuevas, con baja en un clic.</p>
      </div>
      <NewsletterSubscribeForm variant="band" />
    </section>

    {/* 8. How measured */}
    <section className="content-section measurement-section" aria-labelledby="measurement-title">
      <div className="measurement-intro">
        <p className="eyebrow">Cómo trabajamos</p>
        <h2 id="measurement-title">Cada lectura<br /><em>deja sus huellas.</em></h2>
        <p>Una crítica responsable explica qué observa, qué evidencia utilizó y dónde terminan sus conclusiones. No asignamos puntajes arbitrarios ni juzgamos intenciones.</p>
        <Link className="text-link" href="/metodologia">Leer metodología completa <span aria-hidden="true">→</span></Link>
      </div>
      <div className="measurement-steps">
        <div><b>01</b><span>Delimitar el tema y consultar la fuente primaria</span></div>
        <div><b>02</b><span>Separar hechos acreditados, inferencias y límites</span></div>
        <div><b>03</b><span>Contrastar el encuadre sin reproducir texto ajeno</span></div>
        <div><b>04</b><span>Revisar en persona antes de publicar o corregir</span></div>
      </div>
      <aside className="ad-slot" aria-label="Espacio publicitario reservado">
        <span>{ADS_ENABLED ? 'Publicidad' : 'Espacio publicitario reservado · anuncios desactivados'}</span>
      </aside>
    </section>
  </>;
}
