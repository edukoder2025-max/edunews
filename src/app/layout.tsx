import type { Metadata } from 'next';
import type { ReactNode } from 'react';
import './globals.css';
import { SiteFrame } from '@/components/SiteChrome';
import { SiteJsonLd } from '@/components/StructuredData';
import { siteUrl } from '@/lib/demo-content';
import {
  isProductionIndexingEnabled,
  SITE_META_DESCRIPTION,
  SITE_TITLE_DEFAULT,
} from '@/lib/seo-config';

export function generateMetadata(): Metadata {
  const allowIndex = isProductionIndexingEnabled();
  return {
    metadataBase: new URL(siteUrl),
    title: { default: SITE_TITLE_DEFAULT, template: '%s | El Irónico' },
    description: SITE_META_DESCRIPTION,
    alternates: { types: { 'application/rss+xml': '/feed.xml' } },
    openGraph: {
      type: 'website', locale: 'es_AR', siteName: 'El Irónico',
      title: SITE_TITLE_DEFAULT,
      description: SITE_META_DESCRIPTION,
      images: [{ url: '/opengraph-image', width: 1200, height: 630, alt: 'El Irónico — lectura crítica de las noticias' }],
    },
    twitter: {
      card: 'summary_large_image',
      title: SITE_TITLE_DEFAULT,
      description: SITE_META_DESCRIPTION,
      images: ['/opengraph-image'],
    },
    robots: allowIndex
      ? { index: true, follow: true, googleBot: { index: true, follow: true } }
      : { index: false, follow: false, googleBot: { index: false, follow: false } },
  };
}

export default function RootLayout({ children }: Readonly<{ children: ReactNode }>) {
  return (
    <html lang="es-AR">
      <body>
        <SiteJsonLd />
        <SiteFrame>{children}</SiteFrame>
      </body>
    </html>
  );
}
