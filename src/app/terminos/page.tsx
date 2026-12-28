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
  title: 'Términos de uso',
  description: 'Condiciones de uso, atribución de fuentes y alcance de los informes publicados en El Irónico.',
  alternates: { canonical: '/terminos' },
  openGraph: {
    type: 'website',
    locale: 'es_AR',
    siteName: 'El Irónico',
    url: '/terminos',
    title: 'Términos de uso | El Irónico',
    description: 'Condiciones de uso, atribución de fuentes y alcance de los informes publicados en El Irónico.',
    images: [{ url: '/opengraph-image', width: 1200, height: 630, alt: 'Términos de uso | El Irónico' }],
  },
  twitter: {
    card: 'summary_large_image',
    title: 'Términos de uso | El Irónico',
    description: 'Condiciones de uso, atribución de fuentes y alcance de los informes publicados en El Irónico.',
    images: ['/opengraph-image'],
  },
};

export default function TermsPage() {
  const ownerName = resolveEditorialOwnerName() || DEFAULT_EDITORIAL_OWNER_NAME;
  const contactEmail = resolveEditorialContactEmail();

  return <>
    <BreadcrumbJsonLd items={[{ name: 'Inicio', path: '/' }, { name: 'Términos', path: '/terminos' }]} />
    <div className="page-wrap">
      <PageIntro
        eyebrow="Términos de uso"
        title="Alcance del sitio."
        lead="El Irónico es un proyecto personal de lectura crítica de las noticias frente a documentos oficiales."
      />
      <div className="prose">
        <h2>Quién publica y carácter del contenido</h2>
        <p>Este sitio lo hace {ownerName}, un lector particular, no un periodista profesional ni un medio tradicional. Los textos son informativos y de lectura crítica personal; no constituyen asesoramiento legal, económico, financiero ni médico.</p>
        <h2>Uso de inteligencia artificial y posibles errores</h2>
        <p>Uso inteligencia artificial como herramienta auxiliar para leer documentos, hacer cálculos y armar borradores; la revisión final y la decisión de publicar son mías. El contenido puede contener errores. Si encontrás uno, avisame en <Link href="/correcciones">Correcciones</Link>.</p>
        <h2>Atribución y derechos de terceros</h2>
        <p>No reproduzco ni alojo cuerpos completos ni imágenes de artículos de otros medios. Las referencias a documentos oficiales o notas periodísticas usan citas breves (hasta 15 palabras) con enlace y atribución expresa.</p>
        <h2>Servicios vigentes y posible publicidad futura</h2>
        <p>Hoy funcionan el <Link href="/newsletter">Newsletter</Link>, el correo de contacto y correcciones, y los aportes voluntarios con Google cuando están activos en <Link href="/apoyar">Apoyar</Link>, todo bajo mi <Link href="/privacidad">Política de privacidad</Link>. No hay cuentas públicas ni comentarios abiertos. La publicidad está desactivada hoy (`ADS_ENABLED = false`); si en el futuro se habilita, estará marcada y separada del texto.</p>
        <h2>Responsable</h2>
        <p>Responsable: {ownerName}. Contacto y correcciones: <a href={`mailto:${contactEmail}`}>{contactEmail}</a>.</p>
      </div>
    </div>
  </>;
}
