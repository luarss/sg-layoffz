import fs from 'node:fs';
import path from 'node:path';
import Papa from 'papaparse';
import { LayoffEntry, ReviewEntry } from '../src/lib/types';
import { compactSourceUrl, normalizeUrl } from './url-normalize';

export type SourceQuotes = Map<string, string[]>;

export interface GroundingCoverage {
  confirmedHeadcounts: number;
  withSourceText: number;
}

export const SOURCE_QUOTES_FILE = 'source-quotes.csv';

export function parseSourceQuotes(raw: string): SourceQuotes {
  const rows = Papa.parse<Record<string, string>>(raw.replace(/\r\n?/g, '\n'), {
    header: true,
    skipEmptyLines: true,
  }).data;
  const quotes: SourceQuotes = new Map();
  for (const row of rows) {
    const url = normalizeUrl(String(row.source_link ?? '').trim());
    const quote = String(row.quote ?? '').trim();
    if (!url || !quote) continue;
    quotes.set(url, [...(quotes.get(url) ?? []), quote]);
  }
  return quotes;
}

export function readSourceQuotes(
  filePath = path.join(process.cwd(), 'data', SOURCE_QUOTES_FILE)
): SourceQuotes {
  if (!fs.existsSync(filePath)) return new Map();
  return parseSourceQuotes(fs.readFileSync(filePath, 'utf-8'));
}

export function numbersIn(text: string): number[] {
  const matches = text.match(/\d{1,3}(?:,\d{3})+|\d+/g) ?? [];
  return matches.map((match) => Number(match.replace(/,/g, '')));
}

const NUMBER_WORDS: Record<string, number> = {
  two: 2,
  three: 3,
  four: 4,
  five: 5,
  six: 6,
  seven: 7,
  eight: 8,
  nine: 9,
  ten: 10,
  eleven: 11,
  twelve: 12,
  thirteen: 13,
  fourteen: 14,
  fifteen: 15,
  sixteen: 16,
  seventeen: 17,
  eighteen: 18,
  nineteen: 19,
  twenty: 20,
  thirty: 30,
  forty: 40,
  fifty: 50,
  sixty: 60,
  seventy: 70,
  eighty: 80,
  ninety: 90,
};

export function numberWordsIn(text: string): number[] {
  const words = text.toLowerCase().match(/[a-z]+/g) ?? [];
  return words.filter((word) => word in NUMBER_WORDS).map((word) => NUMBER_WORDS[word]);
}

export function sourceTextFor(entry: LayoffEntry, quotes: SourceQuotes): string[] {
  return quotes.get(normalizeUrl(String(entry.source_link ?? ''))) ?? [];
}

export function hasConfirmedHeadcount(entry: LayoffEntry): boolean {
  return entry.status === 'confirmed' && typeof entry.jobs_cut_sg === 'number';
}

export function isHeadcountGrounded(headcount: number, texts: string[]): boolean {
  return texts.some((text) => numbersIn(text).includes(headcount) || numberWordsIn(text).includes(headcount));
}

export function groundingCoverage(entries: LayoffEntry[], quotes: SourceQuotes): GroundingCoverage {
  const confirmed = entries.filter(hasConfirmedHeadcount);
  return {
    confirmedHeadcounts: confirmed.length,
    withSourceText: confirmed.filter((entry) => sourceTextFor(entry, quotes).length > 0).length,
  };
}

export interface SourceQuote {
  source_link: string;
  quote: string;
}

function quoteFor(entry: ReviewEntry): SourceQuote | null {
  const quote = (entry.source_text ?? '').replace(/\s+/g, ' ').trim();
  if (!entry.source_link || numbersIn(quote).length === 0) return null;
  return { source_link: compactSourceUrl(entry.source_link), quote };
}

export function newSourceQuotes(entries: ReviewEntry[], existing: SourceQuotes): SourceQuote[] {
  const fresh: SourceQuote[] = [];
  const seen = new Set<string>();
  for (const entry of entries) {
    const candidate = quoteFor(entry);
    if (!candidate) continue;
    const url = normalizeUrl(candidate.source_link);
    const key = `${url}\n${candidate.quote}`;
    if (seen.has(key) || (existing.get(url) ?? []).includes(candidate.quote)) continue;
    seen.add(key);
    fresh.push(candidate);
  }
  return fresh;
}

export function cacheSourceQuotes(
  entries: ReviewEntry[],
  filePath = path.join(process.cwd(), 'data', SOURCE_QUOTES_FILE)
): number {
  const fresh = newSourceQuotes(entries, readSourceQuotes(filePath));
  if (fresh.length === 0) return 0;
  const rows = Papa.unparse(fresh, { header: false, newline: '\n' });
  const existing = fs.existsSync(filePath) ? fs.readFileSync(filePath, 'utf-8') : 'source_link,quote\n';
  const separator = existing.endsWith('\n') ? '' : '\n';
  fs.writeFileSync(filePath, `${existing}${separator}${rows}\n`);
  return fresh.length;
}
