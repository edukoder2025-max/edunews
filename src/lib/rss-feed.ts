import { siteUrl } from './demo-content';
import { reportExcerpt, type PublishedReport } from './public-reports';
import { SITE_META_DESCRIPTION } from './seo-config';

function escapeXml(value: string): string {
  return value
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&apos;');
}

export function buildRssFeedXml(reports: readonly PublishedReport[]): string {
  const feedUrl = `${siteUrl}/feed.xml`;
  const lastBuild = reports[0]?.publishedAt ? new Date(reports[0].publishedAt) : new Date();
  const lastBuildDate = Number.isNaN(lastBuild.getTime()) ? new Date().toUTCString() : lastBuild.toUTCString();

  const items = reports
    .map((report) => {
      const link = `${siteUrl}/informes/${report.slug}`;
      const pubDateObj = new Date(report.publishedAt);
      const pubDate = Number.isNaN(pubDateObj.getTime()) ? lastBuildDate : pubDateObj.toUTCString();
      const desc = report.bajada || reportExcerpt(report.reportText, 240);
      return [
        '    <item>',
        `      <title>${escapeXml(report.title)}</title>`,
        `      <link>${escapeXml(link)}</link>`,
        `      <guid isPermaLink="true">${escapeXml(link)}</guid>`,
        `      <pubDate>${escapeXml(pubDate)}</pubDate>`,
        `      <description>${escapeXml(desc)}</description>`,
        '    </item>',
      ].join('\n');
    })
    .join('\n');

  return [
    '<?xml version="1.0" encoding="UTF-8"?>',
    '<rss version="2.0" xmlns:atom="http://www.w3.org/2005/Atom">',
    '  <channel>',
    '    <title>El Irónico — Informes</title>',
    `    <link>${escapeXml(siteUrl)}</link>`,
    `    <description>${escapeXml(SITE_META_DESCRIPTION)}</description>`,
    '    <language>es-AR</language>',
    `    <lastBuildDate>${escapeXml(lastBuildDate)}</lastBuildDate>`,
    `    <atom:link href="${escapeXml(feedUrl)}" rel="self" type="application/rss+xml" />`,
    items,
    '  </channel>',
    '</rss>',
  ].filter(Boolean).join('\n');
}
