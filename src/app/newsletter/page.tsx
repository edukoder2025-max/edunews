import type { Metadata } from 'next';
import Link from 'next/link';
import { NewsletterSubscribeForm } from '@/components/NewsletterSubscribeForm';
import { BreadcrumbJsonLd } from '@/components/StructuredData';
import { PageIntro } from '@/components/SiteChrome';

export const metadata: Metadata = {
  title: 'Newsletter',
  description: 'Suscribite para recibir un correo cuando haya informes nuevos en El Irónico, con las fuentes consultadas.',
  alternates: { canonical: '/newsletter' },
  openGraph: {
    type: 'website',
    locale: 'es_AR',
    siteName: 'El Irónico',
    url: '/newsletter',
    title: 'Newsletter | El Irónico',
    description: 'Suscribite para recibir un correo cuando haya informes nuevos en El Irónico, con las fuentes consultadas.',
    images: [{ url: '/opengraph-image', width: 1200, height: 630, alt: 'Newsletter | El Irónico' }],
  },
  twitter: {
    card: 'summary_large_image',
    title: 'Newsletter | El Irónico',
    description: 'Suscribite para recibir un correo cuando haya informes nuevos en El Irónico, con las fuentes consultadas.',
    images: ['/opengraph-image'],
  },
};

export default function NewsletterPage() {
  return (
    <>
      <BreadcrumbJsonLd items={[{ name: 'Inicio', path: '/' }, { name: 'Newsletter', path: '/newsletter' }]} />
      <div className="page-wrap">
        <PageIntro
          eyebrow="Newsletter"
          title="Un correo sin apuro."
          lead="Un correo cuando hay informes nuevos, con las fuentes consultadas. Sin spam, baja en un clic."
        />

        <div className="newsletter-card">
          <NewsletterSubscribeForm variant="card" />
        </div>

        <div className="prose">
          <h2>Cómo funciona</h2>
          <ul>
            <li><b>Solo cuando hay novedades:</b> mando correo únicamente cuando publico informes nuevos; no envío correos vacíos ni repito notas.</li>
            <li><b>Fuentes a la vista:</b> cada entrega enlaza directo al informe y a los documentos consultados.</li>
            <li><b>Baja en un clic:</b> cada correo incluye un enlace directo para cancelar la suscripción.</li>
          </ul>
          <p>Mientras tanto, podés recorrer el archivo en <Link href="/informes">Informes</Link> o ver cómo sostener el proyecto en <Link href="/apoyar">Apoyar</Link>.</p>
        </div>
      </div>
    </>
  );
}
