import type { Metadata } from 'next';
import Link from 'next/link';
import { BreadcrumbJsonLd } from '@/components/StructuredData';
import { PageIntro } from '@/components/SiteChrome';
import {
  DEFAULT_EDITORIAL_OWNER_NAME,
  resolveEditorialContactEmail,
  resolveEditorialOwnerName,
} from '@/lib/seo-config';

export const dynamic = 'force-dynamic';

export const metadata: Metadata = {
  title: 'Privacidad',
  description: 'Cómo trato tus datos, el newsletter, el correo de contacto, los aportes y el uso de inteligencia artificial en El Irónico.',
  alternates: { canonical: '/privacidad' },
  openGraph: {
    type: 'website',
    locale: 'es_AR',
    siteName: 'El Irónico',
    url: '/privacidad',
    title: 'Privacidad | El Irónico',
    description: 'Cómo trato tus datos, el newsletter, el correo de contacto, los aportes y el uso de inteligencia artificial en El Irónico.',
    images: [{ url: '/opengraph-image', width: 1200, height: 630, alt: 'Privacidad | El Irónico' }],
  },
  twitter: {
    card: 'summary_large_image',
    title: 'Privacidad | El Irónico',
    description: 'Cómo trato tus datos, el newsletter, el correo de contacto, los aportes y el uso de inteligencia artificial en El Irónico.',
    images: ['/opengraph-image'],
  },
};

export default function PrivacyPage() {
  const ownerName = resolveEditorialOwnerName() || DEFAULT_EDITORIAL_OWNER_NAME;
  const contactEmail = resolveEditorialContactEmail();

  return <>
    <BreadcrumbJsonLd items={[{ name: 'Inicio', path: '/' }, { name: 'Privacidad', path: '/privacidad' }]} />
    <div className="page-wrap">
      <PageIntro
        eyebrow="Privacidad"
        title="Mínima exposición de datos."
        lead="El sitio público de El Irónico no pide registro de usuarios, no vende listas de contactos y limita la recolección de datos a los servicios voluntarios detallados abajo."
      />
      <div className="prose">
        <h2>Uso de inteligencia artificial</h2>
        <p>Uso inteligencia artificial como herramienta de producción para leer y resumir documentos públicos, rehacer cálculos y preparar borradores. Los correos de quienes se suscriben o me escriben no se cargan en prompts ni se usan para entrenar modelos propios.</p>
        <h2>Newsletter y suscripciones</h2>
        <p>Si te suscribís en <Link href="/newsletter">Newsletter</Link>, tu dirección de correo electrónico se usa únicamente para enviarte avisos sobre informes nuevos. Los envíos se gestionan mediante Brevo, con enlace directo para darte de baja en un clic en cada correo.</p>
        <h2>Contacto y correcciones</h2>
        <p>Los correos que enviás a <a href={`mailto:${contactEmail}`}>{contactEmail}</a> desde <Link href="/contacto">Contacto</Link> o <Link href="/correcciones">Correcciones</Link> se usan solo para responder consultas o revisar correcciones señaladas.</p>
        <h2>Aportes voluntarios</h2>
        <p>Los aportes habilitados en <Link href="/apoyar">Apoyar</Link> se procesan directamente a través de la pasarela externa de Google Reader Revenue Manager. El Irónico no solicita ni guarda datos de tarjetas ni credenciales bancarias.</p>
        <h2>Analítica y posible publicidad futura</h2>
        <p>Hoy la publicidad está desactivada (`ADS_ENABLED = false`) y no se cargan anuncios ni scripts de seguimiento publicitario de terceros. Si en el futuro activo analítica o publicidad (como Google AdSense), voy a actualizar esta página antes detallando proveedores, cookies y opciones de consentimiento.</p>
        <h2>Registros técnicos y responsable</h2>
        <p>La infraestructura de hosting puede registrar metadatos técnicos estándar de conexión (dirección IP o encabezados HTTP) necesarios para entregar las páginas y mantener el servicio. Responsable: {ownerName} (<a href={`mailto:${contactEmail}`}>{contactEmail}</a>).</p>
      </div>
    </div>
  </>;
}
