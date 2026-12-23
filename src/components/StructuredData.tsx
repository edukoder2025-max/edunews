import { siteUrl } from '@/lib/demo-content';

export function BreadcrumbJsonLd({ items }: { items: { name: string; path: string }[] }) {
  const jsonLd = {
    '@context': 'https://schema.org', '@type': 'BreadcrumbList',
    itemListElement: items.map((item, index) => ({
      '@type': 'ListItem', position: index + 1, name: item.name,
      item: `${siteUrl}${item.path}`,
    })),
  };
  return <script type="application/ld+json" dangerouslySetInnerHTML={{ __html: JSON.stringify(jsonLd).replace(/</g, '\\u003c') }} />;
}

export function DemoArticleJsonLd({ headline, path }: { headline: string; path: string }) {
  const jsonLd = {
    '@context': 'https://schema.org', '@type': 'Article', headline,
    description: 'Página de demostración de una plantilla editorial. No es un informe ni contiene cobertura periodística.',
    mainEntityOfPage: `${siteUrl}${path}`,
    author: { '@type': 'Organization', name: 'El Irónico' },
    publisher: { '@type': 'Organization', name: 'El Irónico' },
    image: `${siteUrl}/og-el-ironico.png`,
  };
  return <script type="application/ld+json" dangerouslySetInnerHTML={{ __html: JSON.stringify(jsonLd).replace(/</g, '\\u003c') }} />;
}

export function PublishedArticleJsonLd({
  headline,
  description,
  path,
  publishedAt,
}: {
  headline: string;
  description: string;
  path: string;
  publishedAt: string;
}) {
  const jsonLd = {
    '@context': 'https://schema.org',
    '@type': 'Article',
    headline,
    description,
    datePublished: publishedAt,
    mainEntityOfPage: `${siteUrl}${path}`,
    author: { '@type': 'Organization', name: 'El Irónico' },
    publisher: { '@type': 'Organization', name: 'El Irónico' },
    image: `${siteUrl}/og-el-ironico.png`,
  };
  return <script type="application/ld+json" dangerouslySetInnerHTML={{ __html: JSON.stringify(jsonLd).replace(/</g, '\\u003c') }} />;
}
