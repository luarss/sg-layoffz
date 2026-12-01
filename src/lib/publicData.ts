import { LayoffEntry } from './types';
import { EntryStatus } from './entryStatus';
import { groupEntriesByEvent, GroupedEventEntry } from './groupEvents';
import { isSafeHttpUrl } from './safeUrl';
import { SITE_NAME, SITE_TITLE, FEED_PATH, absoluteUrl, companyPath } from './site';

export interface PublicEvent {
  event_id: string;
  company: string;
  date_announced: string;
  date_reported: string;
  status: EntryStatus;
  jobs_cut_sg: number | null;
  jobs_cut_global: number | null;
  pct_workforce: number | null;
  industry: string;
  notes: string;
  sources: string[];
}

function latestReported(event: GroupedEventEntry): string {
  return [event, ...event.followUps]
    .map((row) => row.date_reported || row.date_announced)
    .sort()
    .reverse()[0];
}

function toPublicEvent(event: GroupedEventEntry): PublicEvent {
  const sources = [event, ...event.followUps].map((row) => row.source_link).filter(isSafeHttpUrl);
  return {
    event_id: event.eventId,
    company: event.company,
    date_announced: event.date_announced,
    date_reported: latestReported(event),
    status: event.status,
    jobs_cut_sg: event.jobs_cut_sg,
    jobs_cut_global: event.jobs_cut_global,
    pct_workforce: event.pct_workforce,
    industry: event.industry,
    notes: event.notes,
    sources: [...new Set(sources)],
  };
}

export function buildPublicEvents(entries: LayoffEntry[]): PublicEvent[] {
  return groupEntriesByEvent(entries).map(toPublicEvent);
}

function escapeXml(value: string): string {
  return value
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

function headcountPhrase(event: PublicEvent): string {
  if (event.jobs_cut_sg != null) return `${event.jobs_cut_sg.toLocaleString('en-SG')} Singapore jobs`;
  return 'Singapore headcount not disclosed';
}

function feedItem(event: PublicEvent, slugOf: (company: string) => string | undefined, siteUrl: string): string {
  const slug = slugOf(event.company);
  const link = slug ? absoluteUrl(companyPath(slug), siteUrl) : event.sources[0] ?? siteUrl;
  const description = [event.notes, event.sources[0] ? `Source: ${event.sources[0]}` : '']
    .filter(Boolean)
    .join(' ');
  return [
    '    <item>',
    `      <title>${escapeXml(`${event.company}: ${headcountPhrase(event)}`)}</title>`,
    `      <link>${escapeXml(link)}</link>`,
    `      <guid isPermaLink="false">${escapeXml(event.event_id)}</guid>`,
    `      <pubDate>${new Date(`${event.date_reported}T00:00:00Z`).toUTCString()}</pubDate>`,
    `      <description>${escapeXml(description)}</description>`,
    '    </item>',
  ].join('\n');
}

export const FEED_SIZE = 50;

export function buildFeed(
  events: PublicEvent[],
  slugOf: (company: string) => string | undefined,
  siteUrl: string
): string {
  const items = events
    .filter((event) => event.status === 'confirmed')
    .filter((event) => !Number.isNaN(Date.parse(event.date_reported)))
    .sort((a, b) => b.date_reported.localeCompare(a.date_reported))
    .slice(0, FEED_SIZE)
    .map((event) => feedItem(event, slugOf, siteUrl));
  return [
    '<?xml version="1.0" encoding="UTF-8"?>',
    '<rss version="2.0" xmlns:atom="http://www.w3.org/2005/Atom">',
    '  <channel>',
    `    <title>${escapeXml(`${SITE_NAME} — ${SITE_TITLE}`)}</title>`,
    `    <link>${escapeXml(siteUrl || '/')}</link>`,
    '    <description>Newly confirmed layoff and retrenchment events in Singapore, each with a linked source. Compiled from public news reports; not affiliated with any government agency.</description>',
    '    <language>en-sg</language>',
    `    <atom:link href="${escapeXml(absoluteUrl(FEED_PATH, siteUrl))}" rel="self" type="application/rss+xml" />`,
    ...items,
    '  </channel>',
    '</rss>',
    '',
  ].join('\n');
}
