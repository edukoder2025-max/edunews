import type { Metadata } from 'next';
import Link from 'next/link';
import { BreadcrumbJsonLd } from '@/components/StructuredData';
import { PageIntro } from '@/components/SiteChrome';

export const metadata: Metadata = {
  title: 'Metodología',
  description: 'Criterios de verificación, separación de hechos e inferencias y trazabilidad de fuentes primarias en El Irónico.',
};

const steps = [
  { num: '01', title: 'Delimitar la pieza y la fuente', body: 'Identificamos el hecho público o documento oficial concreto antes de analizar cómo fue cubierto. Ninguna crítica parte de rumores ni de capturas sin contexto.' },
  { num: '02', title: 'Verificar evidencia primaria', body: 'Consultamos actas, boletines oficiales, datos abiertos o textos íntegros de acceso público. Cada cifra o afirmación relevante debe remitir a una URL verificable.' },
  { num: '03', title: 'Separar hechos, inferencias y opinión', body: 'Distinguimos con claridad qué acreditan los documentos, qué interpretaciones razonables surgen de ellos y qué permanece desconocido.' },
  { num: '04', title: 'Contrastar sin reproducir', body: 'Examinamos el encuadre mediático sin copiar, resumir ni parafrasear artículos de terceros. Las referencias son breves, necesarias y siempre atribuidas.' },
  { num: '05', title: 'Revisión humana y corrección visible', body: 'Ningún texto se publica sin aprobación editorial humana. Si un informe requiere enmienda posterior, se registra de forma pública y fechada.' },
];

export default function MethodPage() {
  return <>
    <BreadcrumbJsonLd items={[{ name: 'Inicio', path: '/' }, { name: 'Metodología', path: '/metodologia' }]} />
    <div className="page-wrap">
      <PageIntro eyebrow="Criterios de trabajo" title="Cómo leemos lo que se publica." lead="La crítica periodística examina decisiones editoriales visibles y las contrasta con evidencia primaria. No adivina intenciones ni reemplaza la cobertura original." />
      <div className="method-grid">
        {steps.map((step) => (
          <article className="method-card" key={step.num}>
            <span className="list-number">{step.num}</span>
            <h2>{step.title}</h2>
            <p>{step.body}</p>
          </article>
        ))}
      </div>
      <div className="prose">
        <h2>Qué queda fuera de nuestro método</h2>
        <p>No asignamos puntajes automáticos de «imparcialidad», no realizamos ataques personales contra periodistas ni publicamos acusaciones sin respaldo documental explícito. Cuando la evidencia disponible no alcanza para sostener un punto, lo declaramos como límite abierto.</p>
        <p><Link className="text-link" href="/informes">Ver informes publicados <span aria-hidden="true">→</span></Link></p>
      </div>
    </div>
  </>;
}
