import { createHash } from 'node:crypto';
import { XMLParser } from 'fast-xml-parser';

export interface ParsedHeadline {
  title: string;
  normalizedTitle: string;
  sha256: string;
  sourceUrl: string;
  publishedAt: string | null;
}

type XmlValue = string | number | boolean | null | undefined | Record<string, unknown> | unknown[];

const parser = new XMLParser({
  attributeNamePrefix: '@_',
  ignoreAttributes: false,
  parseAttributeValue: false,
  parseTagValue: false,
  trimValues: false,
});

function first(value: XmlValue): XmlValue {
  return Array.isArray(value) ? (value[0] as XmlValue) : value;
}

function textValue(value: XmlValue): string | null {
  const candidate = first(value);
  if (typeof candidate === 'string' || typeof candidate === 'number') {
    return String(candidate);
  }
  if (candidate && typeof candidate === 'object') {
    const record = candidate as Record<string, XmlValue>;
    return textValue(record['#text'] ?? record['__cdata'] ?? record['@_href']);
  }
  return null;
}

function cleanHeadline(value: XmlValue): string | null {
  const text = textValue(value);
  if (!text) return null;
  const title = text
    .replace(/<[^>]*>/g, ' ')
    .normalize('NFKC')
    .replace(/[\u0000-\u001f\u007f]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
  return title.length > 0 && title.length <= 500 ? title : null;
}

function safeHttpUrl(value: XmlValue): string | null {
  const text = textValue(value)?.trim();
  if (!text) return null;
  try {
    const url = new URL(text);
    if ((url.protocol !== 'https:' && url.protocol !== 'http:') || url.username || url.password) return null;
    return url.toString();
  } catch {
    return null;
  }
}

function publishedDate(value: XmlValue): string | null {
  const text = textValue(value)?.trim();
  if (!text) return null;
  const timestamp = Date.parse(text);
  return Number.isNaN(timestamp) ? null : new Date(timestamp).toISOString();
}

function asRecords(value: XmlValue): Record<string, XmlValue>[] {
  if (Array.isArray(value)) return value.filter((item): item is Record<string, XmlValue> => Boolean(item) && typeof item === 'object' && !Array.isArray(item));
  if (value && typeof value === 'object') return [value as Record<string, XmlValue>];
  return [];
}

/** Parse only the title, source URL, and publication date; descriptions/content are ignored. */
export function parseRss(xml: string): ParsedHeadline[] {
  if (xml.length > 1_000_000) throw new Error('RSS document exceeds the 1 MB limit');
  const document = parser.parse(xml) as Record<string, XmlValue>;
  const rss = first(document.rss);
  const channel = rss && typeof rss === 'object' ? (rss as Record<string, XmlValue>).channel : document.channel;
  const channelRecord = first(channel);
  const channelItems = channelRecord && typeof channelRecord === 'object'
    ? (channelRecord as Record<string, XmlValue>).item
    : undefined;
  const atomFeed = first(document.feed);
  const atomEntries = atomFeed && typeof atomFeed === 'object'
    ? (atomFeed as Record<string, XmlValue>).entry
    : undefined;
  const records = asRecords(channelItems ?? atomEntries);

  return records.flatMap((item) => {
    const title = cleanHeadline(item.title);
    const sourceUrl = safeHttpUrl(item.link);
    if (!title || !sourceUrl) return [];
    const normalizedTitle = title.normalize('NFKC').toLowerCase().replace(/\s+/g, ' ').trim();
    const sha256 = createHash('sha256').update(normalizedTitle, 'utf8').digest('hex');
    return [{
      title,
      normalizedTitle,
      sha256,
      sourceUrl,
      publishedAt: publishedDate(item.pubDate ?? item.published ?? item.updated ?? item['dc:date']),
    }];
  });
}
