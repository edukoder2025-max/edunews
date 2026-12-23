import { InsigniaOrigen } from './InsigniaOrigen';
import { MedidorClickbait } from './MedidorClickbait';
import type { DemoHeadline } from '../lib/clickbait-demo';
export function TarjetaTitular({ headline }: { headline: DemoHeadline }) {
  return <article className="headline-card">
    <div className="card-meta"><InsigniaOrigen slug={headline.mediumSlug} /><time dateTime={headline.publishedAt}>{new Date(headline.publishedAt).toLocaleString('es-AR', { dateStyle: 'medium', timeStyle: 'short' })}</time></div>
    <h3><a href={headline.sourceUrl} target="_blank" rel="noreferrer">{headline.title}<span className="sr-only"> (abre la URL de origen; fixture sintético)</span></a></h3>
    <div className="card-bottom"><MedidorClickbait score={headline.score} /><span className="synthetic-label">Análisis de demostración</span></div>
  </article>;
}
