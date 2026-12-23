import type { Metadata } from 'next';
import Link from 'next/link';
import { BreadcrumbJsonLd } from '@/components/StructuredData';
import { PageIntro } from '@/components/SiteChrome';

export const metadata: Metadata = {
  title: 'Metodología',
  description: 'Guía de análisis de fuentes, formatos editoriales, reglas de citas y cifras, y aprobación humana en El Irónico.',
};

const steps = [
  { num: '01', title: 'Notas del editor antes que redacción', body: 'Nada se escribe a partir de una URL. Cada pieza nace de notas escritas tras abrir y revisar las fuentes: observaciones propias, qué omite la cobertura, citas exactas y cifras con su contexto.' },
  { num: '02', title: 'Tres clases de fuente', body: 'Distinguimos estrictamente entre fuente primaria (documento, acta, sentencia o estadística original), cobertura analizada (la pieza del medio) y contexto (antecedentes o glosarios). Sin fuente primaria revisada por una persona no se publica un informe.' },
  { num: '03', title: 'Citas breves y cifras respaldadas', body: 'Toda cita textual tiene un máximo de 15 palabras, va con enlace exacto y solo puede provenir de las notas cargadas. Toda cifra lleva valor, unidad, período y base comparativa.' },
  { num: '04', title: 'Hechos separados de inferencias', body: 'No atribuimos intenciones a personas ni medios. Señalamos qué está documentado, qué es atribución, qué es interpretación del editor y qué quedó sin verificar. La ironía, si la hay, va únicamente en el cierre.' },
  { num: '05', title: 'Validación y aprobación humana', body: 'Un validador automático comprueba párrafos, extensión, frases, citas, cifras y aperturas no repetidas. La publicación exige además aprobación humana registrada con fecha y firma.' },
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
        <h2>Nuestros dos formatos editoriales</h2>
        <ul>
          <li><strong>Informe (7 párrafos, objetivo 500–750 palabras):</strong> contexto, qué dicen los documentos, cómo lo encuadra la cobertura, qué queda afuera, hechos e inferencias, preguntas abiertas y límites, y cierre editorial firmado. Exige al menos una fuente primaria revisada y una cobertura analizada.</li>
          <li><strong>Nota breve (4 párrafos, objetivo 250–350 palabras):</strong> observación, qué dicen los documentos, qué falta y cierre breve firmado. Exige al menos una fuente primaria revisada.</li>
        </ul>
        <p>En ambos formatos quedan fuera del conteo de palabras el titular descriptivo (hasta 90 caracteres), la bajada propia (hasta 35 palabras), la ficha completa de fuentes con fechas de documento y revisión, esta nota metodológica y la firma editorial.</p>
        <h2>Qué queda fuera de nuestro método</h2>
        <p>No asignamos puntajes automáticos de «imparcialidad», no realizamos ataques personales contra periodistas ni publicamos acusaciones sin respaldo documental explícito. Cuando la evidencia disponible no alcanza para sostener un punto, lo declaramos como límite abierto.</p>
        <p><Link className="text-link" href="/informes">Ver informes publicados <span aria-hidden="true">→</span></Link></p>
      </div>
    </div>
  </>;
}
