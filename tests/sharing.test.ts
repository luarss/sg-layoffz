import { describe, it, expect } from 'vitest';
import { EMPTY_FILTERS, FilterChoices, Filters, filtersToQuery, queryToFilters } from '../src/lib/filters';
import { groupByCompany, companySlugsByName, slugify } from '../src/lib/companies';
import { buildFeed, buildPublicEvents, FEED_SIZE } from '../src/lib/publicData';
import { INDUSTRIES, LayoffEntry } from '../src/lib/types';

function entry(over: Partial<LayoffEntry> = {}): LayoffEntry {
  return {
    company: 'Acme',
    date_announced: '2026-05-01',
    date_reported: '2026-05-02',
    jobs_cut_sg: 120,
    jobs_cut_global: null,
    pct_workforce: null,
    industry: 'Tech',
    source_link: 'https://www.example.com/1',
    notes: 'Cuts at <HQ> & labs',
    status: 'confirmed',
    event_id: 'acme-2026-05',
    ...over,
  };
}

const DEFAULTS: Filters = { ...EMPTY_FILTERS, period: { kind: 'year', year: 2026 } };
const CHOICES: FilterChoices = { industries: INDUSTRIES, statuses: ['confirmed', 'rumored', 'expired'], years: [2026, 2025] };

describe('filter links', () => {
  it('keeps the default view out of the URL', () => {
    expect(filtersToQuery(DEFAULTS, DEFAULTS)).toBe('');
    expect(queryToFilters('', DEFAULTS, CHOICES)).toEqual(DEFAULTS);
  });

  it('round-trips a filtered view', () => {
    const view: Filters = { search: 'bank & co', industry: 'Finance', status: 'rumored', period: { kind: 'months', months: 12 } };
    const query = filtersToQuery(view, DEFAULTS);
    expect(query).toBe('q=bank+%26+co&industry=Finance&status=rumored&period=months%3A12');
    expect(queryToFilters(`?${query}`, DEFAULTS, CHOICES)).toEqual(view);
  });

  it('distinguishes all time from the default year', () => {
    const allTime: Filters = { ...DEFAULTS, period: { kind: 'all' } };
    expect(filtersToQuery(allTime, DEFAULTS)).toBe('period=all');
    expect(queryToFilters('period=all', DEFAULTS, CHOICES).period).toEqual({ kind: 'all' });
  });

  it('falls back to the default for values the dropdowns cannot show', () => {
    for (const query of ['industry=Space', 'status=maybe', 'status=reference', 'period=soon', 'period=year:1999', 'period=months:-3', 'period=year:2026x']) {
      expect(queryToFilters(query, DEFAULTS, CHOICES), query).toEqual(DEFAULTS);
    }
  });
});

describe('company grouping', () => {
  const keyOf = (name: string) => name.toLowerCase().replace(/ singapore$/, '');
  const rows = [
    entry({ company: 'Acme Singapore', date_announced: '2026-05-03', source_link: 'https://www.example.com/9' }),
    entry({ company: 'Acme' }),
    entry({ company: 'ACME', event_id: 'acme-2026-08', date_announced: '2026-08-01' }),
    entry({ company: 'Tiger Beer', event_id: 'apb-2026-03', date_announced: '2026-03-02', status: 'rumored', jobs_cut_sg: null }),
    entry({ company: 'Heineken', event_id: 'apb-2026-03', date_announced: '2026-03-01', jobs_cut_sg: 130 }),
    entry({ company: 'H&M', event_id: 'h-m-2026-05' }),
    entry({ company: '???', event_id: 'unknown' }),
  ];
  const groups = groupByCompany(rows, keyOf);

  it('keeps every row of an event on exactly one company page', () => {
    const slugsByEvent = new Map<string, Set<string>>();
    for (const group of groups) {
      for (const row of group.entries) {
        slugsByEvent.set(row.event_id, (slugsByEvent.get(row.event_id) ?? new Set()).add(group.slug));
      }
    }
    expect([...slugsByEvent.values()].every((slugs) => slugs.size === 1)).toBe(true);
    expect(groups.find((g) => g.slug === 'heineken')!.entries).toHaveLength(2);
    expect(groups.find((g) => g.slug === 'tiger-beer')).toBeUndefined();
  });

  it('names a company by its primary rows, preferring the canonical spelling on a tie', () => {
    const acme = groups.find((g) => g.slug === 'acme')!;
    expect(acme).toMatchObject({ name: 'Acme', otherNames: ['ACME', 'Acme Singapore'] });
    expect(acme.entries).toHaveLength(3);
  });

  it('links each name shown in the table to the page holding its events', () => {
    expect(groups.map((g) => g.slug).sort()).toEqual(['acme', 'h-and-m', 'heineken']);
    expect(companySlugsByName(groups)).toEqual({ Acme: 'acme', ACME: 'acme', Heineken: 'heineken', 'H&M': 'h-and-m' });
  });

  it('produces URL-safe slugs', () => {
    expect(slugify('crypto.com')).toBe('crypto-com');
    expect(slugify('  Société Générale ')).toBe('soci-t-g-n-rale');
  });
});

describe('public data', () => {
  const rows = [
    entry(),
    entry({ source_link: 'https://www.example.com/2', date_reported: '2026-05-09', jobs_cut_sg: null }),
    entry({ company: 'Globex', event_id: 'globex-2026-06', status: 'expired', date_reported: '2026-06-01' }),
    entry({ company: 'Initech', event_id: 'initech-2026-07', status: 'rumored', jobs_cut_sg: null, date_reported: '2026-07-01', source_link: 'javascript:alert(1)' }),
  ];

  it('exports one record per event with every safe source', () => {
    const events = buildPublicEvents(rows);
    const acme = events.find((e) => e.event_id === 'acme-2026-05')!;
    expect(events).toHaveLength(3);
    expect(acme).toMatchObject({ jobs_cut_sg: 120, date_reported: '2026-05-09', status: 'confirmed' });
    expect(acme.sources).toEqual(['https://www.example.com/1', 'https://www.example.com/2']);
    expect(events.find((e) => e.company === 'Initech')!.sources).toEqual([]);
  });

  it('builds an escaped feed of confirmed events only, newest first', () => {
    const feed = buildFeed(buildPublicEvents(rows), (company) => (company === 'Acme' ? 'acme' : undefined), 'https://example.org');
    expect(feed).toContain('<link>https://example.org/company/acme</link>');
    expect(feed).toContain('Cuts at &lt;HQ&gt; &amp; labs');
    expect(feed).toContain('<title>Acme: 120 Singapore jobs</title>');
    expect(feed).not.toContain('Globex');
    expect(feed).not.toContain('Initech');
  });

  it('lists the newest report first and caps the feed length', () => {
    const two = [entry(), entry({ company: 'Later', event_id: 'later', date_reported: '2026-09-01' })];
    const ordered = buildFeed(buildPublicEvents(two), () => undefined, '');
    expect(ordered.indexOf('Later')).toBeLessThan(ordered.indexOf('Acme'));

    const many = Array.from({ length: FEED_SIZE + 10 }, (_, i) => entry({ event_id: `e${i}`, company: `Co ${i}` }));
    const feed = buildFeed(buildPublicEvents(many), () => undefined, '');
    expect(feed.match(/<item>/g)).toHaveLength(FEED_SIZE);
  });
});
