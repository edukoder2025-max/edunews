import type { Metadata } from 'next';
import { BreadcrumbJsonLd } from '@/components/StructuredData';
import { PageIntro } from '@/components/SiteChrome';

export const metadata: Metadata = {
  title: 'Términos de uso',
  description: 'Condiciones de uso, propiedad intelectual y alcance de los informes de El Irónico.',
};

export default function TermsPage() {
  return <>
    <BreadcrumbJsonLd items={[{ name: 'Inicio', path: '/' }, { name: 'Términos', path: '/terminos' }]} />
    <div className="page-wrap">
      <PageIntro eyebrow="Términos de uso" title="Alcance del contenido editorial." lead="Los informes publicados en El Irónico ofrecen análisis crítico y periodístico sobre asuntos de interés público, basado en fuentes primarias documentadas." />
      <div className="prose">
        <h2>Carácter informativo</h2>
        <p>Los textos publicados tienen fines exclusivamente informativos y de crítica periodística. No constituyen asesoramiento legal, financiero ni profesional de ninguna índole.</p>
        <h2>Atribución y derechos de terceros</h2>
        <p>El Irónico elabora redacción original y no reproduce ni sustituye artículos completos de otros medios. Las referencias a documentos oficiales o publicaciones externas se realizan con enlace y atribución expresa.</p>
        <h2>Servicios desactivados</h2>
        <p>La suscripción por correo, los comentarios y la recepción automática de reportes permanecen desactivados en esta etapa. Cualquier actualización de estos términos se publicará en esta misma página.</p>
      </div>
    </div>
  </>;
}
