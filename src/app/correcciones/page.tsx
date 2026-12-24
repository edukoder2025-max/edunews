import type { Metadata } from 'next';
import Link from 'next/link';
import { BreadcrumbJsonLd } from '@/components/StructuredData';
import { PageIntro } from '@/components/SiteChrome';
import { resolveEditorialContactEmail } from '@/lib/seo-config';

export const dynamic = 'force-dynamic';

export const metadata: Metadata = {
  title: 'Correcciones',
  description: 'Conocé cómo El Irónico recibe, evalúa y documenta correcciones factuales en sus informes publicados.',
};

export default function CorrectionsPage() {
  const contactEmail = resolveEditorialContactEmail();

  return <>
    <BreadcrumbJsonLd items={[{ name: 'Inicio', path: '/' }, { name: 'Correcciones', path: '/correcciones' }]} />
    <div className="page-wrap">
      <PageIntro eyebrow="Transparencia editorial" title="Corregir también es informar." lead="Si un informe publicado contiene un error factual o una atribución imprecisa, la rectificación debe ser visible, concreta y proporcional." />
      {contactEmail ? (
        <div className="notice-card">
          <b>Cómo enviar un señalamiento:</b> Escríbenos a{' '}
          <a href={`mailto:${contactEmail}`} className="source-link">{contactEmail}</a>{' '}
          con el asunto «Corrección editorial» y el respaldo verificable correspondiente.
        </div>
      ) : (
        <div className="notice-card">
          <b>Registro actual:</b> No hay correcciones registradas todavía. El formulario automático de recepción de reportes permanece desactivado en esta etapa.
        </div>
      )}
      <div className="prose">
        <h2>Cómo documentamos una corrección</h2>
        <p>Cada enmienda sustantiva identifica el informe afectado, describe con precisión qué dato o frase se corrigió, aclara el motivo del cambio y deja constancia de la fecha de actualización.</p>
        <h2>Qué datos permiten revisar un señalamiento</h2>
        <ul>
          <li>Título o enlace exacto del informe publicado en El Irónico.</li>
          <li>La afirmación, cifra o referencia que se considera inexacta.</li>
          <li>La fuente primaria o documento verificable que respalda la observación.</li>
        </ul>
        <p>Puedes consultar los criterios completos de verificación en <Link href="/metodologia">Metodología</Link>.</p>
      </div>
    </div>
  </>;
}
