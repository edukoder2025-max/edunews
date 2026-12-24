import type { Metadata } from 'next';
import Link from 'next/link';
import { BreadcrumbJsonLd } from '@/components/StructuredData';
import { PageIntro } from '@/components/SiteChrome';
import { DEFAULT_EDITORIAL_OWNER_NAME, resolveEditorialContactEmail } from '@/lib/seo-config';

export const dynamic = 'force-dynamic';

export const metadata: Metadata = {
  title: 'Sobre el proyecto',
  description: 'Conocé quién edita El Irónico, cómo audita encuadres periodísticos y por qué canal contactar rectificaciones.',
};

export default function AboutPage() {
  const contactEmail = resolveEditorialContactEmail();

  return <>
    <BreadcrumbJsonLd items={[{ name: 'Inicio', path: '/' }, { name: 'Sobre', path: '/sobre' }]} />
    <div className="page-wrap">
      <PageIntro eyebrow="Sobre El Irónico" title="La cobertura también merece ser mirada." lead="El Irónico es un observatorio de crítica periodística y trazabilidad documental de Argentina: contrastamos cómo se cuentan las noticias con las fuentes primarias originales." />
      <div className="notice-card">
        <b>Responsable editorial:</b> {DEFAULT_EDITORIAL_OWNER_NAME} ·{' '}
        <b>Contacto directo:</b>{' '}
        <a href={`mailto:${contactEmail}`} className="source-link">{contactEmail}</a>
      </div>
      <div className="pillars-grid">
        <article className="pillar-card">
          <span className="change-mark">01</span>
          <h3>Análisis propio</h3>
          <p>Contrastamos titulares, cifras y afirmaciones fácticas frente a normas, actas, sentencias y estadísticas oficiales.</p>
        </article>
        <article className="pillar-card">
          <span className="change-mark">02</span>
          <h3>Sin agregación ni plagio</h3>
          <p>No republicamos notas ajenas ni guardamos cuerpos de artículos de terceros; citamos brevemente con enlace expreso.</p>
        </article>
        <article className="pillar-card">
          <span className="change-mark">03</span>
          <h3>Control humano nominal</h3>
          <p>Cada verificación y publicación exige revisión y firma humana expresa antes de llegar al archivo público.</p>
        </article>
      </div>
      <div className="prose">
        <h2>Por qué existe este proyecto</h2>
        <p>En un ecosistema saturado de titulares veloces y réplicas en serie, importa verificar qué evidencia sostiene una afirmación y qué cambió entre el documento oficial y el encuadre mediático.</p>
        <h2>Compromiso con el lector</h2>
        <p>Mantenemos separados los hechos comprobables, las declaraciones oficiales, las inferencias y los límites metodológicos. Si detectás un dato inexacto o querés ejercer derecho a réplica, escribinos a <a href={`mailto:${contactEmail}`}>{contactEmail}</a> o consultá <Link href="/correcciones">Correcciones</Link>.</p>
        <p><Link className="text-link" href="/metodologia">Conocer el método completo <span aria-hidden="true">→</span></Link></p>
      </div>
    </div>
  </>;
}
