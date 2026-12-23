import Link from 'next/link';
import { DEMO_MEDIA } from '../lib/clickbait-demo';
export function InsigniaOrigen({ slug }: { slug: string }) {
  const medium = DEMO_MEDIA.find((item) => item.slug === slug);
  if (!medium) return <span className="origin-badge">Fuente no disponible</span>;
  return <Link className="origin-badge" href={`/medio/${medium.slug}`} title={`Ver ficha de ${medium.name}`}>{medium.name} · {medium.country}</Link>;
}
