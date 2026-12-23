import type { Metadata } from 'next';
import Link from 'next/link';
import { BreadcrumbJsonLd } from '@/components/StructuredData';
import { PageIntro } from '@/components/SiteChrome';

export const metadata: Metadata = {
  title: 'Sobre el proyecto',
  description: 'Qué es El Irónico, por qué analiza el encuadre informativo y cuáles son sus estándares de independencia y control humano.',
};

export default function AboutPage() {
  return <>
    <BreadcrumbJsonLd items={[{ name: 'Inicio', path: '/' }, { name: 'Sobre', path: '/sobre' }]} />
    <div className="page-wrap">
      <PageIntro eyebrow="Sobre El Irónico" title="La cobertura también merece ser mirada." lead="El Irónico es una publicación de crítica periodística y análisis de medios: observamos cómo se narran los asuntos públicos y contrastamos cada encuadre con fuentes primarias verificables." />
      <div className="pillars-grid">
        <article className="pillar-card">
          <span className="change-mark">01</span>
          <h3>Análisis propio</h3>
          <p>Escribimos crítica original sobre decisiones editoriales, omisiones de contexto y usos de datos públicos.</p>
        </article>
        <article className="pillar-card">
          <span className="change-mark">02</span>
          <h3>Sin agregación ni plagio</h3>
          <p>No republicamos noticias, no extraemos cuerpos de artículos ajenos ni sustituimos a los medios originales.</p>
        </article>
        <article className="pillar-card">
          <span className="change-mark">03</span>
          <h3>Supervisión humana</h3>
          <p>Toda herramienta de asistencia editorial opera bajo control humano obligatorio antes de cualquier publicación.</p>
        </article>
      </div>
      <div className="prose">
        <h2>Por qué existe este proyecto</h2>
        <p>En un ecosistema saturado de titulares veloces y piezas replicadas en serie, rara vez se analiza qué evidencia faltó para sostener una afirmación o qué cambio de enfoque altera el sentido de un documento oficial. El Irónico pone el foco justamente ahí: en los mecanismos visibles del relato informativo.</p>
        <h2>Compromiso con el lector</h2>
        <p>Mantenemos separados los hechos comprobables, las inferencias y las preguntas abiertas. Cuando un análisis tiene límites metodológicos, los explicita en el propio texto en lugar de disimularlos.</p>
        <p><Link className="text-link" href="/metodologia">Conocer el método completo <span aria-hidden="true">→</span></Link></p>
      </div>
    </div>
  </>;
}
