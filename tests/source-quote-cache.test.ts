import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { cacheSourceQuotes, newSourceQuotes, parseSourceQuotes, readSourceQuotes } from '../scripts/headcount-grounding';
import { ReviewEntry } from '../src/lib/types';
import { normalizeUrl } from '../scripts/url-normalize';

function candidate(over: Partial<ReviewEntry> = {}): ReviewEntry {
  return {
    company: 'Acme',
    date_announced: '2026-12-01',
    date_reported: '2026-12-01',
    jobs_cut_sg: 120,
    jobs_cut_global: null,
    pct_workforce: null,
    industry: 'Tech',
    source_link: 'https://example.com/acme',
    notes: '',
    status: 'rumored',
    event_id: '',
    review_id: 'r1',
    candidate_urls: '',
    snippet: '',
    source_text: 'Acme cuts 120 jobs. Acme said it will cut 120 roles in Singapore.',
    ...over,
  };
}

describe('newSourceQuotes', () => {
  it('keeps verbatim text that contains a number', () => {
    expect(newSourceQuotes([candidate()], new Map())).toEqual([
      { source_link: 'https://example.com/acme', quote: 'Acme cuts 120 jobs. Acme said it will cut 120 roles in Singapore.' },
    ]);
  });

  it('skips entries without source text, without numbers, or without a link', () => {
    const entries = [
      candidate({ source_text: undefined }),
      candidate({ source_text: 'Acme restructures its regional team.' }),
      candidate({ source_link: '' }),
    ];
    expect(newSourceQuotes(entries, new Map())).toEqual([]);
  });

  it('collapses whitespace so multi-line snippets stay on one CSV line', () => {
    const [quote] = newSourceQuotes([candidate({ source_text: 'Acme cuts\n 120\r\n jobs' })], new Map());
    expect(quote.quote).toBe('Acme cuts 120 jobs');
  });

  it('drops quotes already cached for the normalised URL and repeats within the batch', () => {
    const existing = parseSourceQuotes(
      'source_link,quote\nhttps://example.com/acme?utm_source=x,"Acme cuts 120 jobs. Acme said it will cut 120 roles in Singapore."\n'
    );
    expect(newSourceQuotes([candidate()], existing)).toEqual([]);
    expect(newSourceQuotes([candidate(), candidate({ review_id: 'r2' })], new Map())).toHaveLength(1);
  });
});

describe('cacheSourceQuotes', () => {
  let directory: string;
  let filePath: string;

  beforeEach(() => {
    directory = fs.mkdtempSync(path.join(os.tmpdir(), 'source-quotes-'));
    filePath = path.join(directory, 'source-quotes.csv');
  });

  afterEach(() => {
    fs.rmSync(directory, { recursive: true, force: true });
  });

  it('creates the file with a header and round-trips quotes containing commas and quotes', () => {
    const text = 'Acme, the "big" firm, cuts 1,200 jobs';
    expect(cacheSourceQuotes([candidate({ source_text: text })], filePath)).toBe(1);
    expect(fs.readFileSync(filePath, 'utf-8').startsWith('source_link,quote\n')).toBe(true);
    expect(readSourceQuotes(filePath).get(normalizeUrl('https://example.com/acme'))).toEqual([text]);
  });

  it('appends only new quotes on later runs', () => {
    cacheSourceQuotes([candidate()], filePath);
    const second = candidate({ source_link: 'https://example.com/beta', source_text: 'Beta lays off 45 staff' });
    expect(cacheSourceQuotes([candidate(), second], filePath)).toBe(1);
    expect(readSourceQuotes(filePath).size).toBe(2);
    expect(cacheSourceQuotes([candidate(), second], filePath)).toBe(0);
  });

  it('appends after an existing file that lacks a trailing newline', () => {
    fs.writeFileSync(filePath, 'source_link,quote\nhttps://example.com/old,Old cuts 10 jobs');
    cacheSourceQuotes([candidate()], filePath);
    expect(readSourceQuotes(filePath).size).toBe(2);
  });
});
