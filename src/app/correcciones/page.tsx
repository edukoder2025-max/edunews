import type { Metadata } from 'next';
import Link from 'next/link';
import { BreadcrumbJsonLd } from '@/components/StructuredData';
import { PageIntro } from '@/components/SiteChrome';
import { listPublishedCorrections } from '@/lib/public-corrections';
import { formatReportDate } from '@/lib/public-reports';
import { resolveEditorialContactEmail } from '@/lib/seo-config';

export const revalidate = 60;

export const metadata: Metadata = {
  title: 'Correcciones',
  description: 'Cómo avisarme si encontrás un error en El Irónico y qué información publico en cada corrección.',
};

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

        <h2>Registro de correcciones</h2>
        {corrections.length > 0 ? (
          <div className="corrections-table-wrap">
            <table className="corrections-table">
              <thead>
                <tr>
                  <th>Fecha</th>
                  <th>Informe</th>
                  <th>Qué cambió y por qué</th>
                </tr>
              </thead>
              <tbody>
                {corrections.map((item) => (
                  <tr key={item.id} id={`corr-${item.id}`}>
                    <td className="correction-date-cell">{formatReportDate(item.fecha)}</td>
                    <td>
                      {item.informeSlug ? (
                        <Link href={`/informes/${item.informeSlug}`}>{item.informeTitulo || item.informeSlug}</Link>
                      ) : (
                        <span>{item.informeTitulo || 'Informe'}</span>
                      )}
                    </td>
                    <td>{item.nota}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        ) : (
          <div className="notice-card" role="status">
            Todavía no hay correcciones registradas.
          </div>
        )}
        <p><Link className="text-link" href="/metodologia">Ver cómo lo hago <span aria-hidden="true">→</span></Link></p>
      </div>
    </div>
  </>;
}
