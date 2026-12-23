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
    description: 'Medio de análisis crítico original sobre cobertura periodística, contraste de encuadres y trazabilidad con fuentes primarias verificadas.',
    openGraph: {
      type: 'website', locale: 'es_AR', siteName: 'El Irónico',
      title: 'El Irónico — Crítica periodística y verificación de fuentes',
      description: 'Análisis crítico original sobre cómo se narran los asuntos públicos, con fuentes primarias verificadas.',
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
