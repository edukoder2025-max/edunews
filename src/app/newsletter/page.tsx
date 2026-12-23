import type { Metadata } from 'next';
import Link from 'next/link';
import { NewsletterSubscribeForm } from '@/components/NewsletterSubscribeForm';
import { BreadcrumbJsonLd } from '@/components/StructuredData';
import { PageIntro } from '@/components/SiteChrome';

export const metadata: Metadata = {
  title: 'Newsletter',
  description: 'Suscribite a la carta editorial de El Irónico para recibir nuevos informes verificados con sus fuentes primarias.',
};

export default function NewsletterPage() {
  return (
    <>
      <BreadcrumbJsonLd items={[{ name: 'Inicio', path: '/' }, { name: 'Newsletter', path: '/newsletter' }]} />
      <div className="page-wrap">
        <PageIntro
          eyebrow="Newsletter editorial"
          title="Una lectura para hacer con tiempo."
          lead="La carta editorial reúne los informes verificados más recientes con enlace directo a sus fuentes primarias. No enviamos correos vacíos ni repetimos informes ya enviados."
        />

        <div className="newsletter-card">
          <NewsletterSubscribeForm variant="card" />
        </div>

        <div className="prose">
          <h2>Cómo funciona el envío</h2>
          <ul>
            <li><b>Frecuencia inteligente:</b> el envío automático revisa una vez por día si hay informes nuevos publicados; si no hay novedades, no envía ningún correo.</li>
            <li><b>Transparencia y fuentes:</b> cada entrega enlaza directamente al análisis publicado y detalla la cantidad de fuentes primarias verificadas.</li>
            <li><b>Baja inmediata:</b> cada correo incluye un enlace directo para cancelar la suscripción en un clic.</li>
          </ul>
          <p>Mientras tanto, podés explorar todo el archivo en <Link href="/informes">Informes</Link> o conocer cómo apoyarnos en <Link href="/apoyar">Apoyar</Link>.</p>
        </div>
      </div>
    </>
  );
}
