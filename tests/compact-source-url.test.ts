import { describe, it, expect } from 'vitest';
import fs from 'node:fs';
import path from 'node:path';
import Papa from 'papaparse';
import { compactSourceUrl, normalizeUrl } from '../scripts/url-normalize';

const GNEWS_ARTICLE = 'https://news.google.com/rss/articles/CBMiowFBVV95cUxQdEF3ZHhqQ1Axd0pYUndtMktp';

describe('compactSourceUrl', () => {
  it('drops Google News tracking params and keeps the case-sensitive article id', () => {
    expect(compactSourceUrl(`${GNEWS_ARTICLE}?oc=5&hl=en-US&gl=US&ceid=US:en`)).toBe(GNEWS_ARTICLE);
    expect(compactSourceUrl(`${GNEWS_ARTICLE}?oc=5`)).toBe(GNEWS_ARTICLE);
  });

  it('keeps non-tracking Google News params', () => {
    expect(compactSourceUrl(`${GNEWS_ARTICLE}?oc=5&foo=bar`)).toBe(`${GNEWS_ARTICLE}?foo=bar`);
  });

  it('keeps hl/gl/oc/ceid on hosts other than news.google.com', () => {
    expect(compactSourceUrl('https://example.com/a?hl=en&oc=5')).toBe('https://example.com/a?hl=en&oc=5');
  });

  it('drops utm_*, fbclid and gclid on any host', () => {
    expect(compactSourceUrl('https://example.com/a?utm_source=x&utm_medium=y')).toBe('https://example.com/a');
    expect(compactSourceUrl('https://mothership.sg/2026/07/story/?fbclid=abc')).toBe('https://mothership.sg/2026/07/story/');
    expect(compactSourceUrl('https://example.com/a?gclid=abc&id=7')).toBe('https://example.com/a?id=7');
  });

  it('keeps unrelated params in their original order', () => {
    const url = 'https://www.linkedin.com/posts/x/?utm_source=share&rcm=ABC&utm_medium=android';
    expect(compactSourceUrl(url)).toBe('https://www.linkedin.com/posts/x/?rcm=ABC');
    expect(compactSourceUrl('https://www.scmp.com/a?module=x&pgtype=y')).toBe('https://www.scmp.com/a?module=x&pgtype=y');
  });

  it('keeps the layoffsg event id that identifies the row', () => {
    expect(compactSourceUrl('https://layoffsg.com/feed?event=abc123')).toBe('https://layoffsg.com/feed?event=abc123');
    expect(compactSourceUrl('https://layoffsg.com/feed?utm_source=x&event=abc123')).toBe(
      'https://layoffsg.com/feed?event=abc123'
    );
  });

  it('drops a trailing bare question mark', () => {
    expect(compactSourceUrl('https://example.com/a?')).toBe('https://example.com/a');
  });

  it('preserves the fragment', () => {
    expect(compactSourceUrl('https://example.com/a?utm_source=x#part')).toBe('https://example.com/a#part');
  });

  it('leaves Wayback snapshot URLs untouched', () => {
    const url = `https://web.archive.org/web/20260608030856/${GNEWS_ARTICLE}?oc=5`;
    expect(compactSourceUrl(url)).toBe(url);
  });

  it('leaves empty and query-less values unchanged', () => {
    expect(compactSourceUrl('')).toBe('');
    expect(compactSourceUrl('https://example.com/a')).toBe('https://example.com/a');
  });
});

function sourceLinksIn(filename: string): string[] {
  const filePath = path.join(process.cwd(), 'data', filename);
  if (!fs.existsSync(filePath)) return [];
  const raw = fs.readFileSync(filePath, 'utf-8').replace(/\r\n?/g, '\n');
  const rows = Papa.parse<Record<string, string>>(raw, { header: true, skipEmptyLines: true }).data;
  return rows.map((row) => String(row.source_link ?? '')).filter(Boolean);
}

describe('compactSourceUrl preserves the dedup key', () => {
  const files = ['layoffs.csv', 'rejected.csv', 'review-queue.csv', 'source-quotes.csv'];

  it.each(files)('normalizeUrl is unchanged for every source_link in %s', (filename) => {
    const changed = sourceLinksIn(filename).filter((url) => normalizeUrl(compactSourceUrl(url)) !== normalizeUrl(url));
    expect(changed).toEqual([]);
  });

  it.each(files)('every source_link in %s is already compact', (filename) => {
    const loose = sourceLinksIn(filename).filter((url) => compactSourceUrl(url) !== url);
    expect(loose).toEqual([]);
  });
});
