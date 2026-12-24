import type { Metadata } from 'next';
import Link from 'next/link';
import { BreadcrumbJsonLd } from '@/components/StructuredData';
import { PageIntro } from '@/components/SiteChrome';
import { resolveEditorialContactEmail } from '@/lib/seo-config';

export const dynamic = 'force-dynamic';

export const metadata: Metadata = {
  title: 'Contacto',
  description: 'Consultá los canales de contacto editorial y recepción de rectificaciones disponibles en El Irónico.',
};

export default function ContactPage() {
  const contactEmail = resolveEditorialContactEmail();

  return <>
    <BreadcrumbJsonLd items={[{ name: 'Inicio', path: '/' }, { name: 'Contacto', path: '/contacto' }]} />
    <div className="page-wrap">
      <PageIntro eyebrow="Contacto" title="Canales editoriales." lead="Los señalamientos de correcciones, consultas institucionales y pedidos de aclaración requieren un canal verificado con política clara de tratamiento de datos." />
      {contactEmail ? (
        <div className="notice-card">
          <b>Canal editorial habilitado:</b> Puedes escribirnos a{' '}
          <a href={`mailto:${contactEmail}`} className="source-link">{contactEmail}</a>{' '}
          indicando el enlace del informe y la documentación respaldatoria si solicitas una aclaración o rectificación.
        </div>
      ) : (
        <div className="notice-card">
          <b>Canal en preparación:</b> No hay un formulario web ni casilla pública configurada todavía en esta edición. No ingreses datos personales sensibles.
        </div>
      )}
      <div className="prose">
        <h2>Consultas y rectificaciones</h2>
        <p>Las solicitudes vinculadas a exactitud factual, fuentes citadas o derecho a réplica se evalúan junto con nuestra <Link href="/correcciones">política de correcciones</Link> y nuestra <Link href="/privacidad">política de privacidad</Link>.</p>
      </div>
    </div>
  </>;
}
