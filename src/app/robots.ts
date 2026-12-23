import type { MetadataRoute } from 'next';
import { siteUrl } from '@/lib/demo-content';
import { isProductionIndexingEnabled } from '@/lib/seo-config';

export const dynamic = 'force-dynamic';

/** Keeps Preview closed to crawlers; allows public indexing in Production while hiding /admin, /login, and /api. */
export default function robots(): MetadataRoute.Robots {
  if (!isProductionIndexingEnabled()) {
    return { rules: [{ userAgent: '*', disallow: '/' }] };
  }
  return {
    rules: [{ userAgent: '*', allow: '/', disallow: ['/admin', '/login', '/api'] }],
    sitemap: `${siteUrl}/sitemap.xml`,
  };
}
