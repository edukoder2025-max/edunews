import type { Metadata } from 'next';
import Link from 'next/link';
import { BreadcrumbJsonLd } from '@/components/StructuredData';
import { PageIntro } from '@/components/SiteChrome';
import { DEFAULT_EDITORIAL_OWNER_NAME, resolveEditorialContactEmail } from '@/lib/seo-config';

export const dynamic = 'force-dynamic';

export const metadata: Metadata = {
  title: 'Términos de uso',
  description: 'Leé las condiciones de uso, atribución de fuentes y alcance editorial de los contenidos de El Irónico.',
};

export default function TermsPage() {
  const contactEmail = resolveEditorialContactEmail();

  return <>
    <BreadcrumbJsonLd items={[{ name: 'Inicio', path: '/' }, { name: 'Términos', path: '/terminos' }]} />
    <div className="page-wrap">
      <PageIntro eyebrow="Términos de uso" title="Alcance del contenido editorial." lead="Los informes publicados en El Irónico ofrecen análisis crítico y trazabilidad documental sobre asuntos de interés público a partir de fuentes verificables." />
      <div className="prose">
        <h2>Carácter informativo</h2>
        <p>Los textos publicados tienen fines exclusivamente informativos y de crítica periodística. No constituyen asesoramiento legal, financiero ni profesional de ninguna índole.</p>
        <h2>Atribución y derechos de terceros</h2>
        <p>El Irónico elabora redacción original y no reproduce, sustituye ni aloja cuerpos completos ni imágenes de artículos de otros medios. Las referencias a documentos oficiales o publicaciones periodísticas se realizan mediante citas breves (hasta 15 palabras) con enlace y atribución expresa.</p>
        <h2>Servicios vigentes y participación</h2>
        <p>La suscripción al <Link href="/newsletter">Newsletter</Link>, las solicitudes de rectificación o derecho a réplica en <Link href="/correcciones">Correcciones</Link> y los aportes voluntarios mediante Google en <Link href="/apoyar">Apoyar</Link> funcionan conforme a las reglas publicadas y a nuestra <Link href="/privacidad">Política de privacidad</Link>. No existen cuentas públicas ni comentarios abiertos en esta edición.</p>
        <h2>Responsable editorial</h2>
        <p>Edición y supervisión humana a cargo de {DEFAULT_EDITORIAL_OWNER_NAME}. Consultas institucionales o rectificaciones: <a href={`mailto:${contactEmail}`}>{contactEmail}</a>.</p>
      </div>
    </div>
  </>;
}
