import { describe, it, expect } from 'vitest';
import {
  groundingCoverage,
  isHeadcountGrounded,
  numbersIn,
  parseSourceQuotes,
  readSourceQuotes,
} from '../scripts/headcount-grounding';
import { analyzeDataset, findUngroundedHeadcounts, newWarnings, warningFingerprint } from '../scripts/validate';
import { readCsv } from '../src/lib/csv';
import { LayoffEntry } from '../src/lib/types';

function entry(over: Partial<LayoffEntry> = {}): LayoffEntry {
  return {
    company: 'Mediacorp',
    date_announced: '2025-09-15',
    date_reported: '2025-09-15',
    jobs_cut_sg: 93,
    jobs_cut_global: null,
    pct_workforce: null,
    industry: 'Other',
    source_link: 'https://www.straitstimes.com/singapore/mediacorp-cuts-93-jobs',
    notes: '',
    status: 'confirmed',
    event_id: 'mediacorp-2025-09',
    ...over,
  };
}

const QUOTES_CSV = [
  'source_link,quote',
  'https://web.archive.org/web/20260101000000/https://www.straitstimes.com/singapore/mediacorp-cuts-93-jobs/,"Mediacorp is cutting 93 jobs, about 3 per cent of its workforce."',
  'https://www.example.com/dbs,"DBS will shed 4,000 contract and temporary roles across the region over three years."',
].join('\n');

describe('numbersIn', () => {
  it('reads plain and comma-grouped integers', () => {
    expect(numbersIn('cuts 1,860 staff across 2 sites, 93 in Singapore')).toEqual([1860, 2, 93]);
  });
});

describe('isHeadcountGrounded', () => {
  it('requires the exact headcount to appear in some cached text', () => {
    expect(isHeadcountGrounded(93, ['Mediacorp is cutting 93 jobs'])).toBe(true);
    expect(isHeadcountGrounded(9, ['Mediacorp is cutting 93 jobs'])).toBe(false);
    expect(isHeadcountGrounded(4000, ['nothing here', 'shed 4,000 roles'])).toBe(true);
  });
});

describe('parseSourceQuotes', () => {
  it('keys quotes by normalized source URL so Wayback and live links match', () => {
    const quotes = parseSourceQuotes(QUOTES_CSV);
    expect(quotes.get('straitstimes.com/singapore/mediacorp-cuts-93-jobs')).toHaveLength(1);
  });
});

describe('findUngroundedHeadcounts', () => {
  const quotes = parseSourceQuotes(QUOTES_CSV);

  it('passes a confirmed headcount found in its cached quote', () => {
    expect(findUngroundedHeadcounts([entry()], quotes)).toEqual([]);
  });

  it('warns when a confirmed headcount is missing from its cached quote', () => {
    const warnings = findUngroundedHeadcounts([entry({ jobs_cut_sg: 930 })], quotes);
    expect(warnings.map((w) => w.type)).toEqual(['ungrounded-headcount']);
    expect(warnings[0].rows).toEqual([1]);
  });

  it('flags a regional forecast recorded as a Singapore headcount when the quote does not match', () => {
    const dbs = entry({ company: 'DBS', jobs_cut_sg: 4100, source_link: 'https://www.example.com/dbs' });
    expect(findUngroundedHeadcounts([dbs], quotes)).toHaveLength(1);
  });

  it('stays silent where no source text is cached', () => {
    expect(findUngroundedHeadcounts([entry({ source_link: 'https://www.example.com/other' })], quotes)).toEqual([]);
  });

  it('only checks confirmed rows that carry a Singapore headcount', () => {
    const rows = [entry({ status: 'rumored', jobs_cut_sg: 930 }), entry({ jobs_cut_sg: null })];
    expect(findUngroundedHeadcounts(rows, quotes)).toEqual([]);
  });

  it('reports how many confirmed headcounts have cached source text', () => {
    const rows = [entry(), entry({ source_link: 'https://www.example.com/other' }), entry({ jobs_cut_sg: null })];
    expect(groundingCoverage(rows, quotes)).toEqual({ confirmedHeadcounts: 2, withSourceText: 1 });
  });
});

describe('grounding against the baseline', () => {
  it('finds every committed confirmed headcount grounded in the committed quote cache', () => {
    const analysis = analyzeDataset(readCsv('layoffs.csv'), null, new Set(), new Set(), readSourceQuotes());
    expect(analysis.warnings.filter((w) => w.type === 'ungrounded-headcount')).toEqual([]);
    expect(analysis.grounding.confirmedHeadcounts).toBeGreaterThan(0);
  });

  it('treats a newly added quote that contradicts its row as a new warning', () => {
    const rows = [entry({ jobs_cut_sg: 930 })];
    const before = analyzeDataset(rows, null, new Set(), new Set(), new Map()).warnings;
    const after = analyzeDataset(rows, null, new Set(), new Set(), parseSourceQuotes(QUOTES_CSV)).warnings;
    expect(newWarnings(after, before).map(warningFingerprint)).toEqual([
      'ungrounded-headcount :: straitstimes.com/singapore/mediacorp-cuts-93-jobs',
    ]);
  });
});
