import { siteUrl } from '@/lib/demo-content';
import {
  resolveEditorialContactEmail,
  resolveEditorialOwnerName,
  SITE_META_DESCRIPTION,
} from '@/lib/seo-config';

export function SiteJsonLd() {
  const email = resolveEditorialContactEmail();
  const jsonLd = [
    {
      '@context': 'https://schema.org',
      '@type': 'WebSite',
      name: 'El Irónico',
      url: siteUrl,
      description: SITE_META_DESCRIPTION,
      inLanguage: 'es-AR',
    },
    {
      '@context': 'https://schema.org',
      '@type': 'Organization',
      name: 'El Irónico',
      url: siteUrl,
      description: SITE_META_DESCRIPTION,
      email,
    },
  ];
  return <script type="application/ld+json" dangerouslySetInnerHTML={{ __html: JSON.stringify(jsonLd).replace(/</g, '\\u003c') }} />;
}

export function BreadcrumbJsonLd({ items }: { items: { name: string; path: string }[] }) {
  const jsonLd = {
    '@context': 'https://schema.org',
    '@type': 'BreadcrumbList',
    itemListElement: items.map((item, index) => ({
      '@type': 'ListItem',
      position: index + 1,
      name: item.name,
      item: `${siteUrl}${item.path}`,
    })),
  };
  return <script type="application/ld+json" dangerouslySetInnerHTML={{ __html: JSON.stringify(jsonLd).replace(/</g, '\\u003c') }} />;
}

export function DemoArticleJsonLd({ headline, path }: { headline: string; path: string }) {
  const ownerName = resolveEditorialOwnerName();
  const jsonLd = {
    '@context': 'https://schema.org',
    '@type': 'Article',
    headline,
    description: 'Página de demostración de una plantilla editorial. No es un informe ni contiene cobertura real.',
    mainEntityOfPage: `${siteUrl}${path}`,
    author: { '@type': 'Person', name: ownerName },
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
  modifiedAt,
}: {
  headline: string;
  description: string;
  path: string;
  publishedAt: string;
  modifiedAt?: string;
}) {
  const ownerName = resolveEditorialOwnerName();
  const jsonLd = {
    '@context': 'https://schema.org',
    '@type': 'Article',
    headline,
    description,
    datePublished: publishedAt,
    dateModified: modifiedAt ?? publishedAt,
    mainEntityOfPage: `${siteUrl}${path}`,
    author: { '@type': 'Person', name: ownerName },
    publisher: { '@type': 'Organization', name: 'El Irónico' },
    image: `${siteUrl}/og-el-ironico.png`,
  };
  return <script type="application/ld+json" dangerouslySetInnerHTML={{ __html: JSON.stringify(jsonLd).replace(/</g, '\\u003c') }} />;
}
