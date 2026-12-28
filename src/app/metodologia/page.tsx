import type { Metadata } from 'next';
import Link from 'next/link';
import { BreadcrumbJsonLd } from '@/components/StructuredData';
import { PageIntro } from '@/components/SiteChrome';
import { formatReportDate } from '@/lib/public-reports';

export const metadata: Metadata = {
  title: 'Metodología',
  description: 'Cómo comparo noticias con documentos oficiales, qué hace la IA, qué hago yo y qué no garantiza cada etiqueta.',
  alternates: { canonical: '/metodologia' },
  openGraph: {
    type: 'website',
    locale: 'es_AR',
    siteName: 'El Irónico',
    url: '/metodologia',
    title: 'Metodología | El Irónico',
    description: 'Cómo comparo noticias con documentos oficiales, qué hace la IA, qué hago yo y qué no garantiza cada etiqueta.',
    images: [{ url: '/opengraph-image', width: 1200, height: 630, alt: 'Metodología | El Irónico' }],
  },
  twitter: {
    card: 'summary_large_image',
    title: 'Metodología | El Irónico',
    description: 'Cómo comparo noticias con documentos oficiales, qué hace la IA, qué hago yo y qué no garantiza cada etiqueta.',
    images: ['/opengraph-image'],
  },
};

const METHODOLOGY_UPDATED_AT = new Date().toISOString();

export default function MethodPage() {
  const updatedLabel = formatReportDate(METHODOLOGY_UPDATED_AT);

  return <>
    <BreadcrumbJsonLd items={[{ name: 'Inicio', path: '/' }, { name: 'Metodología', path: '/metodologia' }]} />
    <div className="page-wrap">
      <PageIntro
        eyebrow="Cómo lo hago"
        title="Las cartas sobre la mesa."
        lead="Uso inteligencia artificial como herramienta de trabajo y reviso cada informe en persona antes de publicarlo. Acá explico qué hago, cómo lo hago y qué límites tiene."
      />
      <div className="method-grid">
        <article className="method-card">
          <span className="list-number">01</span>
          <h2>Qué hago</h2>
          <p>Comparo afirmaciones concretas de las noticias con documentos oficiales y dejo todas las fuentes a la vista para que cualquiera pueda comprobarlas por su cuenta.</p>
        </article>
        <article className="method-card">
          <span className="list-number">02</span>
          <h2>Qué hace la IA</h2>
          <p>Me ayuda a leer y resumir documentos oficiales, rehacer cálculos, sugerir posibles hallazgos y preparar borradores de trabajo.</p>
        </article>
        <article className="method-card">
          <span className="list-number">03</span>
          <h2>Qué hago yo</h2>
          <p>Elijo la nota, compruebo las fuentes originales, decido qué se afirma, redacto la versión final, apruebo y publico. Ningún informe sale sin mi aprobación previa.</p>
        </article>
        <article className="method-card">
          <span className="list-number">04</span>
          <h2>Cómo elijo las notas y por qué trato igual a todos los medios</h2>
          <p>Priorizo notas con cifras, fechas, normas o datos que se puedan comprobar en un documento. Aplico el mismo método a todos los medios y limito la concentración para que ninguno supere el 40 % de los informes publicados en los últimos 30 días.</p>
        </article>
      </div>

      <div className="prose">
        <h2 id="que-significa">Qué significan las etiquetas y qué NO garantizan</h2>
        <ul>
          <li>
            <strong>«Contrastado con fuentes primarias»:</strong> cada dato central se comparó con un documento oficial y una persona revisó el informe. No garantiza que no haya errores: si encontrás uno, avisame.
          </li>
          <li>
            <strong>Fuente primaria:</strong> norma, anexo, fallo judicial, estadística o dato oficial original.
          </li>
          <li>
            <strong>Fuente declarativa:</strong> comunicado o declaración oficial; expresa la versión de una autoridad, pero no reemplaza al documento original.
          </li>
          <li>
            <strong>Cobertura analizada:</strong> la nota del medio que se comenta; nunca cuenta como fuente primaria.
          </li>
          <li>
            <strong>Contexto:</strong> referencia complementaria para ubicar el tema.
          </li>
        </ul>

        <h2>Qué hago con las citas y qué no hago</h2>
        <p>Uso citas breves (hasta 15 palabras) siempre con enlace al original. No copio ni republico artículos ni imágenes de otros medios.</p>

        <h2>Límites y errores posibles</h2>
        <p>No salto muros de pago. Si no pude comprobar un dato central, lo declaro en el propio informe.</p>

        <h2>Cómo corrijo</h2>
        <p>Si encontrás un error factual con respaldo en un documento, escribime desde <Link href="/contacto">Contacto</Link>. Cuando corrijo un informe publicado, muestro el aviso «Corregido el [fecha]» en la propia pieza y dejo el detalle en <Link href="/correcciones">Correcciones</Link>. No prometo registro automático ni plazos fijos de respuesta.</p>

        <p className="small-note"><strong>Última actualización:</strong> {updatedLabel}.</p>
        <p><Link className="text-link" href="/informes">Ver informes publicados <span aria-hidden="true">→</span></Link></p>
      </div>
    </div>
  </>;
}
