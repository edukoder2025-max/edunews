import type { Metadata } from 'next';
import Link from 'next/link';
import { BreadcrumbJsonLd } from '@/components/StructuredData';
import { PageIntro } from '@/components/SiteChrome';
import {
  DEFAULT_EDITORIAL_OWNER_NAME,
  resolveEditorialContactEmail,
  resolveEditorialOwnerName,
  resolvePublicAboutWhyText,
} from '@/lib/seo-config';

export const dynamic = 'force-dynamic';

export const metadata: Metadata = {
  title: 'Sobre el proyecto',
  description: 'Quién hace El Irónico, cómo uso inteligencia artificial y cómo contactarme para señalar errores o correcciones.',
  alternates: { canonical: '/sobre' },
  openGraph: {
    type: 'website',
    locale: 'es_AR',
    siteName: 'El Irónico',
    url: '/sobre',
    title: 'Sobre el proyecto | El Irónico',
    description: 'Quién hace El Irónico, cómo uso inteligencia artificial y cómo contactarme para señalar errores o correcciones.',
    images: [{ url: '/opengraph-image', width: 1200, height: 630, alt: 'Sobre el proyecto | El Irónico' }],
  },
  twitter: {
    card: 'summary_large_image',
    title: 'Sobre el proyecto | El Irónico',
    description: 'Quién hace El Irónico, cómo uso inteligencia artificial y cómo contactarme para señalar errores o correcciones.',
    images: ['/opengraph-image'],
  },
};

export default function AboutPage() {
  const ownerName = resolveEditorialOwnerName() || DEFAULT_EDITORIAL_OWNER_NAME;
  const contactEmail = resolveEditorialContactEmail();
  const whyText = resolvePublicAboutWhyText();

  return <>
    <BreadcrumbJsonLd items={[{ name: 'Inicio', path: '/' }, { name: 'Sobre', path: '/sobre' }]} />
    <div className="page-wrap">
      <PageIntro
        eyebrow="Sobre El Irónico"
        title="Un lector mirando cómo se cuentan las noticias."
        lead="El Irónico lo hace una persona que no es periodista: un lector que compara lo que dicen las noticias con los documentos oficiales."
      />
      <div className="notice-card">
        <b>Responsable:</b> {ownerName} ·{' '}
        <b>Contacto:</b>{' '}
        <a href={`mailto:${contactEmail}`} className="source-link">{contactEmail}</a>
      </div>
      <div className="prose">
        <p>
          El Irónico lo hace una persona que no es periodista: un lector que compara lo que dicen las noticias con los documentos oficiales. Sí, tengo una mirada propia, y la declaro. Uso inteligencia artificial para leer documentos, contrastar cifras y preparar borradores; la redacción final y la decisión de publicar son mías. Me puedo equivocar. Cuando pasa, lo corrijo a la vista en la sección <Link href="/correcciones">Correcciones</Link>, y si encontrás un error podés escribirme a <a href={`mailto:${contactEmail}`}>{contactEmail}</a> o pasar por <Link href="/contacto">Contacto</Link>. Cada informe muestra sus fuentes para que lo compruebes por tu cuenta.
        </p>
        {whyText && (
          <>
            <h2>Por qué existe este proyecto</h2>
            <p>{whyText}</p>
          </>
        )}
        <p><Link className="text-link" href="/metodologia">Cómo lo hago (Metodología) <span aria-hidden="true">→</span></Link></p>
      </div>
    </div>
  </>;
}
