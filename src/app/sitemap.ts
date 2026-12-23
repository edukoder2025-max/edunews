import type { MetadataRoute } from 'next';
import { corePages } from '@/lib/demo-content';
import { listPublishedInformes } from '@/lib/public-reports';
import { createSitemapEntries } from '@/lib/sitemap';

export const dynamic = 'force-dynamic';

export default async function sitemap(): Promise<MetadataRoute.Sitemap> {
  const published = await listPublishedInformes(100);
  const pagesWithArchive = [
    ...corePages,
    { path: '/informes', title: 'Informes' },
  ];
  return createSitemapEntries(
    pagesWithArchive,
    [],
    published.map((report) => ({ slug: report.slug, publishedAt: report.publishedAt })),
  );
}
