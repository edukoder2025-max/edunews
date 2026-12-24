import type { Metadata } from 'next';
import Link from 'next/link';
import { BreadcrumbJsonLd } from '@/components/StructuredData';
import { PageIntro } from '@/components/SiteChrome';
import { DEFAULT_EDITORIAL_OWNER_NAME, resolveEditorialContactEmail } from '@/lib/seo-config';

export const dynamic = 'force-dynamic';

export const metadata: Metadata = {
  title: 'Privacidad',
  description: 'Consultá cómo El Irónico trata consultas, suscripciones al newsletter, aportes y cookies en el sitio público.',
};

export default function PrivacyPage() {
  const contactEmail = resolveEditorialContactEmail();

  return <>
    <BreadcrumbJsonLd items={[{ name: 'Inicio', path: '/' }, { name: 'Privacidad', path: '/privacidad' }]} />
    <div className="page-wrap">
      <PageIntro eyebrow="Privacidad" title="Mínima exposición de datos." lead="El sitio público de El Irónico no solicita registro de usuarios, no vende bases de contactos y limita la recolección de datos a los servicios voluntarios informados abajo." />
      <div className="prose">
        <h2>Newsletter y suscripciones</h2>
        <p>Quienes se suscriben voluntariamente en <Link href="/newsletter">Newsletter</Link> brindan su dirección de correo electrónico únicamente para recibir avisos sobre nuevos informes publicados. La gestión de envíos se realiza mediante el proveedor Brevo, con enlace directo para darse de baja de forma inmediata en cada correo y sin cesión comercial a terceros.</p>
        <h2>Contacto y pedidos de rectificación</h2>
        <p>Las comunicaciones enviadas al correo editorial (<a href={`mailto:${contactEmail}`}>{contactEmail}</a>) mencionado en <Link href="/contacto">Contacto</Link> y <Link href="/correcciones">Correcciones</Link> se utilizan exclusivamente para responder consultas, verificar documentación respaldatoria y tramitar solicitudes de aclaración o derecho a réplica.</p>
        <h2>Contribuciones voluntarias</h2>
        <p>Los aportes habilitados en <Link href="/apoyar">Apoyar</Link> se procesan directamente a través de la pasarela externa de Google Reader Revenue Manager. El Irónico no solicita ni almacena datos de tarjetas ni credenciales bancarias.</p>
        <h2>Analítica y publicidad</h2>
        <p>Los espacios publicitarios permanecen desactivados en esta versión (`ADS_ENABLED = false`) y no se cargan anuncios programáticos ni scripts de seguimiento publicitario de terceros. Si en el futuro se habilitan Google AdSense o herramientas de medición equivalentes, se actualizará previamente esta política detallando proveedores, cookies y opciones de consentimiento antes de su activación.</p>
        <h2>Registros técnicos y responsable</h2>
        <p>La infraestructura de alojamiento y red puede registrar metadatos técnicos estándar de conexión (dirección IP o encabezados HTTP) estrictamente necesarios para entregar las páginas y proteger la disponibilidad del servicio. Responsable editorial: {DEFAULT_EDITORIAL_OWNER_NAME} (<a href={`mailto:${contactEmail}`}>{contactEmail}</a>).</p>
      </div>
    </div>
  </>;
}
