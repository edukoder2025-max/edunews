import type { Metadata } from 'next';
import Link from 'next/link';
import { CorrectionsList } from '@/components/CorrectionNotice';
import { BreadcrumbJsonLd } from '@/components/StructuredData';
import { PageIntro } from '@/components/SiteChrome';
import { listPublishedCorrections } from '@/lib/public-corrections';
import { resolveEditorialContactEmail } from '@/lib/seo-config';

export const dynamic = 'force-dynamic';

export const metadata: Metadata = {
  title: 'Correcciones',
  description: 'Cómo avisarme si encontrás un error en El Irónico y qué información publico en cada corrección.',
  alternates: { canonical: '/correcciones' },
  openGraph: {
    type: 'website',
    locale: 'es_AR',
    siteName: 'El Irónico',
    url: '/correcciones',
    title: 'Correcciones | El Irónico',
    description: 'Cómo avisarme si encontrás un error en El Irónico y qué información publico en cada corrección.',
    images: [{ url: '/opengraph-image', width: 1200, height: 630, alt: 'Correcciones | El Irónico' }],
  },
  twitter: {
    card: 'summary_large_image',
    title: 'Correcciones | El Irónico',
    description: 'Cómo avisarme si encontrás un error en El Irónico y qué información publico en cada corrección.',
    images: ['/opengraph-image'],
  },
};

const RETIRED_REPORTS = [
  {
    id: 'retiro-asueto-bcra',
    fecha: '27 de diciembre de 2026',
    informe: 'Asueto bancario del 31 de diciembre: precisión legal tras la polémica',
    motivo: 'Retirado por reparo erróneo sobre la nomenclatura oficial del BCRA: «Comunicación «P» 51247» corresponde oficialmente a Comunicados de Prensa.',
  },
  {
    id: 'retiro-agricultura-areas',
    fecha: '27 de diciembre de 2026',
    informe: 'Agricultura pasó de 62 a 33 áreas, pero el decreto reasigna funciones',
    motivo: 'Retirado por usar un comunicado oficial en lugar del texto del Decreto 1515/2026 como fuente primaria, incluir reparos de bajo valor y atribuir al medio citas del parte oficial.',
  },
  {
    id: 'retiro-clint-eastwood-perfil',
    fecha: '24 de diciembre de 2026',
    informe: 'Cobertura sobre Clint Eastwood en Perfil',
    motivo: 'Retirado por falta de fuente primaria externa, crítica central incorrecta, género mal clasificado y posible error sobre una persona.',
  },
  {
    id: 'retiro-lote-anterior',
    fecha: '24 de diciembre de 2026',
    informe: 'Retiro de 10 informes del generador anterior (obituario de Clint Eastwood en Perfil, pólizas en Perfil Córdoba, CIPER Chile, río Mapocho y 6 piezas previas)',
    motivo: 'Retirados tras la revisión interna por no cumplir el estándar actual de contraste con documentos primarios.',
  },
] as const;

export default async function CorrectionsPage() {
  const contactEmail = resolveEditorialContactEmail();
  const corrections = await listPublishedCorrections(50);

  return <>
    <BreadcrumbJsonLd items={[{ name: 'Inicio', path: '/' }, { name: 'Correcciones', path: '/correcciones' }]} />
    <div className="page-wrap">
      <PageIntro
        eyebrow="Transparencia"
        title="Si me equivoco, lo corrijo a la vista."
        lead="No soy infalible y uso inteligencia artificial como ayuda. Si un informe tiene un error factual o una atribución imprecisa, la corrección tiene que verse clara y concreta."
      />
      <div className="notice-card">
        <b>Cómo avisarme un error:</b> escribime a{' '}
        <a href={`mailto:${contactEmail}`} className="source-link">{contactEmail}</a>{' '}
        o pasá por <Link href="/contacto">Contacto</Link> con el enlace al informe, la frase o cifra que ves mal y el documento oficial que lo respalda.
      </div>
      <div className="prose">
        <h2>Qué publico en una corrección</h2>
        <ul>
          <li>La fecha en la que actualizo el informe.</li>
          <li>El informe afectado, con enlace directo.</li>
          <li>Qué cambió y por qué cambió.</li>
        </ul>
        <p>En la página del informe afectado también muestro el aviso «Corregido el [fecha]» cuando la corrección queda publicada acá.</p>

        <h2>Correcciones en informes publicados</h2>
        <CorrectionsList corrections={corrections} />

        <h2>Informes retirados (despublicados)</h2>
        <p>Cuando un informe tiene un error de base que no se resuelve con un ajuste puntual, lo retiro de la portada, del archivo y del mapa del sitio, y dejo el motivo a la vista acá.</p>
        <div className="corrections-table-wrap">
          <table className="corrections-table">
            <thead>
              <tr>
                <th>Fecha</th>
                <th>Informe</th>
                <th>Motivo del retiro</th>
              </tr>
            </thead>
            <tbody>
              {RETIRED_REPORTS.map((item) => (
                <tr key={item.id} id={item.id}>
                  <td className="correction-date-cell">{item.fecha}</td>
                  <td>{item.informe}</td>
                  <td>{item.motivo}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>

        <p><Link className="text-link" href="/metodologia">Ver cómo lo hago <span aria-hidden="true">→</span></Link></p>
      </div>
    </div>
  </>;
}
