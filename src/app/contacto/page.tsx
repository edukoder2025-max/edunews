import type { Metadata } from 'next';
import Link from 'next/link';
import { BreadcrumbJsonLd } from '@/components/StructuredData';
import { PageIntro } from '@/components/SiteChrome';
import { resolveEditorialContactEmail } from '@/lib/seo-config';

export const dynamic = 'force-dynamic';

export const metadata: Metadata = {
  title: 'Contacto',
  description: 'Cómo escribirme para señalar un error, mandar un documento oficial o hacer una consulta sobre El Irónico.',
  alternates: { canonical: '/contacto' },
  openGraph: {
    type: 'website',
    locale: 'es_AR',
    siteName: 'El Irónico',
    url: '/contacto',
    title: 'Contacto | El Irónico',
    description: 'Cómo escribirme para señalar un error, mandar un documento oficial o hacer una consulta sobre El Irónico.',
    images: [{ url: '/opengraph-image', width: 1200, height: 630, alt: 'Contacto | El Irónico' }],
  },
  twitter: {
    card: 'summary_large_image',
    title: 'Contacto | El Irónico',
    description: 'Cómo escribirme para señalar un error, mandar un documento oficial o hacer una consulta sobre El Irónico.',
    images: ['/opengraph-image'],
  },
};

export default function ContactPage() {
  const contactEmail = resolveEditorialContactEmail();

  return <>
    <BreadcrumbJsonLd items={[{ name: 'Inicio', path: '/' }, { name: 'Contacto', path: '/contacto' }]} />
    <div className="page-wrap">
      <PageIntro
        eyebrow="Contacto"
        title="Escribime directo."
        lead="Si encontraste un error, querés acercar un documento oficial o hacer una consulta sobre algún informe, usá este correo."
      />
      <div className="notice-card">
        <b>Correo de contacto:</b>{' '}
        <a href={`mailto:${contactEmail}`} className="source-link">{contactEmail}</a>.
        {' '}Si señalás un error factual, sumá el enlace al informe y el documento que respalda la observación.
      </div>
      <div className="prose">
        <h2>Consultas y correcciones</h2>
        <p>
          Podés ver qué incluyo cuando publico una enmienda en <Link href="/correcciones">Correcciones</Link> y cómo trato los correos que recibo en <Link href="/privacidad">Privacidad</Link>.
        </p>
      </div>
    </div>
  </>;
}
