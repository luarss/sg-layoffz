export const SITE_NAME = 'sg-layoffz';
export const SITE_TITLE = 'Singapore Layoff Tracker';
export const SITE_URL = process.env.NEXT_PUBLIC_SITE_URL ?? '';

export const DATA_CSV_PATH = '/data/layoffs.csv';
export const DATA_JSON_PATH = '/data/events.json';
export const FEED_PATH = '/feed.xml';

export function absoluteUrl(path: string, siteUrl: string = SITE_URL): string {
  return siteUrl ? `${siteUrl}${path}` : path;
}

export function companyPath(slug: string): string {
  return `/company/${slug}`;
}
