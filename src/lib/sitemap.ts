import { MIN_HEADLINES_FOR_SITEMAP, siteUrl } from './demo-content';

type ReportForSitemap = { date: string; headlines: readonly string[] };
type PageForSitemap = { path: string; title: string };
type PublishedInformeForSitemap = { slug: string; publishedAt: string };

const SAFE_SLUG = /^[a-z0-9]+(?:-[a-z0-9]+)*$/;

function isIsoDate(value: string): boolean {
  return /^\d{4}-\d{2}-\d{2}$/.test(value)
    && !Number.isNaN(Date.parse(`${value}T00:00:00Z`))
    && new Date(`${value}T00:00:00Z`).toISOString().slice(0, 10) === value;
}

export function createSitemapEntries(
  pages: readonly PageForSitemap[],
  reports: readonly ReportForSitemap[],
  publishedInformes: readonly PublishedInformeForSitemap[] = [],
) {
  const core = pages
    .filter(({ path }) => !path.startsWith('/admin') && !path.startsWith('/login') && path !== '/404' && !path.includes('?'))
    .map(({ path }) => ({ url: `${siteUrl}${path}`, changeFrequency: 'monthly' as const, priority: path === '/' ? 1 : 0.5 }));
  const reportsInSitemap = reports
    .filter(({ date, headlines }) => isIsoDate(date) && headlines.length >= MIN_HEADLINES_FOR_SITEMAP && !date.includes('/admin'))
    .map(({ date }) => ({ url: `${siteUrl}/informes/${date}`, changeFrequency: 'monthly' as const, priority: 0.7 }));
  const publishedEntries = publishedInformes
    .filter(({ slug }) => SAFE_SLUG.test(slug) && !slug.includes('admin'))
    .map(({ slug, publishedAt }) => {
      const parsedDate = Date.parse(publishedAt);
      return {
        url: `${siteUrl}/informes/${slug}`,
        ...(Number.isNaN(parsedDate) ? {} : { lastModified: new Date(parsedDate) }),
        changeFrequency: 'weekly' as const,
        priority: 0.8,
      };
    });
  return [...core, ...reportsInSitemap, ...publishedEntries];
}
