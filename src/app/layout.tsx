import type { Metadata } from 'next';
import type { ReactNode } from 'react';
import './globals.css';
import { SiteFrame } from '@/components/SiteChrome';
import { siteUrl } from '@/lib/demo-content';
import { isProductionIndexingEnabled } from '@/lib/seo-config';

export function generateMetadata(): Metadata {
  const allowIndex = isProductionIndexingEnabled();
  return {
    metadataBase: new URL(siteUrl),
    title: { default: 'El Irónico — Crítica periodística y verificación de fuentes', template: '%s | El Irónico' },
    description: 'Crítica periodística sobre cómo los medios cubren los asuntos públicos y qué fuentes sostienen cada afirmación.',
    openGraph: {
      type: 'website', locale: 'es_AR', siteName: 'El Irónico',
      title: 'El Irónico — Crítica periodística y verificación de fuentes',
      description: 'Crítica periodística sobre el encuadre mediático de los asuntos públicos y sus fuentes documentadas.',
      images: [{ url: '/opengraph-image', width: 1200, height: 630, alt: 'El Irónico — leer también cómo se cuenta' }],
    },
    twitter: { card: 'summary_large_image', images: ['/opengraph-image'] },
    robots: allowIndex
      ? { index: true, follow: true, googleBot: { index: true, follow: true } }
      : { index: false, follow: false, googleBot: { index: false, follow: false } },
  };
}

export default function RootLayout({ children }: Readonly<{ children: ReactNode }>) {
  return <html lang="es-AR"><body><SiteFrame>{children}</SiteFrame></body></html>;
}
