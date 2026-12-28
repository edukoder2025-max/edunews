import type { Metadata } from 'next';
import Link from 'next/link';
import { GoogleContribution } from '@/components/GoogleContribution';
import { BreadcrumbJsonLd } from '@/components/StructuredData';
import { PageIntro } from '@/components/SiteChrome';
import { getGoogleSwgPublicationId } from '@/lib/google-donations';

export const dynamic = 'force-dynamic';

export const metadata: Metadata = {
  title: 'Apoyar',
  description: 'Cómo podés apoyar El Irónico con un aporte voluntario a través de Google.',
  alternates: { canonical: '/apoyar' },
  openGraph: {
    type: 'website',
    locale: 'es_AR',
    siteName: 'El Irónico',
    url: '/apoyar',
    title: 'Apoyar | El Irónico',
    description: 'Cómo podés apoyar El Irónico con un aporte voluntario a través de Google.',
    images: [{ url: '/opengraph-image', width: 1200, height: 630, alt: 'Apoyar | El Irónico' }],
  },
  twitter: {
    card: 'summary_large_image',
    title: 'Apoyar | El Irónico',
    description: 'Cómo podés apoyar El Irónico con un aporte voluntario a través de Google.',
    images: ['/opengraph-image'],
  },
};

export default function ApoyarPage() {
  const publicationId = getGoogleSwgPublicationId();

  return (
    <>
      <BreadcrumbJsonLd items={[{ name: 'Inicio', path: '/' }, { name: 'Apoyar', path: '/apoyar' }]} />
      <div className="page-wrap">
        <PageIntro
          eyebrow="Apoyo de lectores"
          title="Bancá este proyecto."
          lead="El Irónico no tiene pauta oficial ni patrocinios editoriales. Hoy se sostiene con aportes de lectores; si en el futuro hubiera anuncios, estarían marcados y separados del contenido."
        />

        <div className="pillars-grid">
          <article className="pillar-card">
            <span className="change-mark">01</span>
            <h3>Para qué sirve tu aporte</h3>
            <p>Para pagar hosting, dominio y las herramientas —incluida la inteligencia artificial— que uso para leer y contrastar documentos.</p>
          </article>
          <article className="pillar-card">
            <span className="change-mark">02</span>
            <h3>Sin condicionamientos</h3>
            <p>Aportar no cambia el método ni compra cobertura. Todos los informes siguen abiertos y con las mismas fuentes a la vista.</p>
          </article>
          <article className="pillar-card">
            <span className="change-mark">03</span>
            <h3>Transparencia si hay anuncios</h3>
            <p>Hoy la publicidad está desactivada. Si alguna vez activo anuncios, van identificados y separados del texto.</p>
          </article>
        </div>

        <section className="support-box" aria-labelledby="support-action-title">
          <div>
            <p className="template-label">APORTE CON GOOGLE</p>
            <h2 id="support-action-title">Aportá de forma simple y segura.</h2>
            <p>El pago se procesa directamente a través de la pasarela de Google. El Irónico no solicita ni almacena datos de tu tarjeta.</p>
          </div>
          <div className="support-box-action">
            <GoogleContribution publicationId={publicationId} />
          </div>
        </section>

        <p className="small-note">
          ¿Querés ver primero cómo trabajo? <Link className="text-link" href="/metodologia">Cómo lo hago <span aria-hidden="true">→</span></Link>
        </p>
      </div>
    </>
  );
}
