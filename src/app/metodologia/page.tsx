import type { Metadata } from 'next';
import Link from 'next/link';
import { BreadcrumbJsonLd } from '@/components/StructuredData';
import { PageIntro } from '@/components/SiteChrome';

export const metadata: Metadata = {
  title: 'Metodología',
  description: 'Conocé cómo clasificamos piezas periodísticas, exigimos fuentes primarias y aplicamos revisión humana en El Irónico.',
};

const steps = [
  { num: '01', title: 'Validación de lectura y género', body: 'Verificamos que la pieza haya sido leída completa (~150+ palabras útiles, sin paywall ni corte) y la clasificamos en su género y tipo editorial; las piezas de entretenimiento o celebridades solo se auditan ante error factual verificable.' },
  { num: '02', title: 'Medio analizado vs. fuente primaria', body: 'Nunca confundimos el artículo del medio criticado (cobertura analizada) con una fuente primaria externa. Tanto los informes verificados como las notas breves exigen al menos una fuente primaria externa revisada por una persona real.' },
  { num: '03', title: 'Nombres concretos, pasajes y cifras', body: 'Nombramos explícitamente a las personas, empresas y organismos involucrados. Toda cita textual tiene hasta 15 palabras con enlace exacto, y toda cifra incluye valor, unidad, período y fuente.' },
  { num: '04', title: 'Hechos separados de inferencias', body: 'No atribuimos intenciones ocultas ni dictamos condenas morales sin pruebas. Contrastamos qué afirma la cobertura frente a la evidencia y los criterios del género, dejando la ironía únicamente en el cierre sobre el oficio periodístico.' },
  { num: '05', title: 'Validación y aprobación humana', body: 'Un validador determinista comprueba extensión, género, pasajes, cifras y aperturas no repetidas. La publicación exige además aprobación humana registrada con fecha y firma.' },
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
