import type { Metadata } from 'next';
import { BreadcrumbJsonLd } from '@/components/StructuredData';
import { PageIntro } from '@/components/SiteChrome';

export const metadata: Metadata = {
  title: 'Privacidad',
  description: 'Consultá cómo El Irónico trata datos técnicos mínimos, suscripciones y cookies en el sitio público.',
};

export default function PrivacyPage() {
  return <>
    <BreadcrumbJsonLd items={[{ name: 'Inicio', path: '/' }, { name: 'Privacidad', path: '/privacidad' }]} />
    <div className="page-wrap">
      <PageIntro eyebrow="Privacidad" title="Mínima exposición de datos." lead="El sitio público de El Irónico no solicita registro de usuarios, no recopila correos en formularios desactivados y no vende información personal." />
      <div className="prose">
        <h2>Formularios y suscripciones</h2>
        <p>Las áreas de newsletter y contacto permanecen desactivadas en esta versión y no almacenan direcciones ni mensajes enviados por visitantes.</p>
        <h2>Analítica y publicidad</h2>
        <p>Los espacios publicitarios se encuentran reservados y desactivados en esta versión. Si en el futuro se incorporan servicios de medición o publicidad como Google AdSense, se actualizará esta política con el detalle de cookies, proveedores y opciones de consentimiento antes de activarlos.</p>
        <h2>Registros técnicos de alojamiento</h2>
        <p>La infraestructura de servidor y red puede registrar metadatos técnicos básicos de conexión (como dirección IP o encabezados HTTP estándar) estrictamente necesarios para entregar las páginas y proteger la disponibilidad del servicio.</p>
      </div>
    </div>
  </>;
}
