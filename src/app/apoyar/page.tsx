import type { Metadata } from 'next';
import Link from 'next/link';
import { GoogleContribution } from '@/components/GoogleContribution';
import { BreadcrumbJsonLd } from '@/components/StructuredData';
import { PageIntro } from '@/components/SiteChrome';
import { getGoogleSwgPublicationId } from '@/lib/google-donations';

export const dynamic = 'force-dynamic';

export const metadata: Metadata = {
  title: 'Apoyar',
  description: 'Contribuí al periodismo crítico independiente de El Irónico mediante Google Reader Revenue Manager.',
};

export default function ApoyarPage() {
  const publicationId = getGoogleSwgPublicationId();

  return (
    <>
      <BreadcrumbJsonLd items={[{ name: 'Inicio', path: '/' }, { name: 'Apoyar', path: '/apoyar' }]} />
      <div className="page-wrap">
        <PageIntro
          eyebrow="Sostenimiento independiente"
          title="Apoyá el análisis con evidencia."
          lead="El Irónico investiga encuadres mediáticos frente a fuentes primarias verificables. Podés colaborar con una contribución a través de la pasarela oficial de Google Reader Revenue Manager."
        />

        <div className="pillars-grid">
          <article className="pillar-card">
            <span className="change-mark">01</span>
            <h3>Por qué financiar crítica verificable</h3>
            <p>Contrastar titulares con documentos oficiales, registros públicos y datos trazables requiere tiempo editorial, revisión humana e infraestructura dedicada.</p>
          </article>
          <article className="pillar-card">
            <span className="change-mark">02</span>
            <h3>Independencia editorial</h3>
            <p>No vendemos cobertura ni aceptamos condicionamientos políticos o corporativos. Ninguna contribución altera la metodología ni el criterio de revisión.</p>
          </article>
          <article className="pillar-card">
            <span className="change-mark">03</span>
            <h3>Qué financia tu aporte</h3>
            <p>Hosting, verificación documental, herramientas de monitoreo de cobertura y mantenimiento del boletín abierto con acceso libre a los informes.</p>
          </article>
        </div>

        <section className="support-box" aria-labelledby="support-action-title">
          <div>
            <p className="template-label">CONTRIBUCIÓN CON GOOGLE</p>
            <h2 id="support-action-title">Aportá de forma simple y segura.</h2>
            <p>El pago se procesa directamente a través de la pasarela de Google. El Irónico no solicita ni almacena datos de tu tarjeta.</p>
          </div>
          <div className="support-box-action">
            <GoogleContribution publicationId={publicationId} />
          </div>
        </section>

        <p className="small-note">
          ¿Querés conocer primero cómo trabajamos cada informe? <Link className="text-link" href="/metodologia">Leer metodología completa <span aria-hidden="true">→</span></Link>
        </p>
      </div>
    </>
  );
}
