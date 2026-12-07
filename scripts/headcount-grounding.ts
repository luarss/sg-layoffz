import fs from 'node:fs';
import path from 'node:path';
import Papa from 'papaparse';
import { LayoffEntry } from '../src/lib/types';
import { normalizeUrl } from './url-normalize';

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

export function sourceTextFor(entry: LayoffEntry, quotes: SourceQuotes): string[] {
  return quotes.get(normalizeUrl(String(entry.source_link ?? ''))) ?? [];
}

export function hasConfirmedHeadcount(entry: LayoffEntry): boolean {
  return entry.status === 'confirmed' && typeof entry.jobs_cut_sg === 'number';
}

export function isHeadcountGrounded(headcount: number, texts: string[]): boolean {
  return texts.some((text) => numbersIn(text).includes(headcount));
}

export function groundingCoverage(entries: LayoffEntry[], quotes: SourceQuotes): GroundingCoverage {
  const confirmed = entries.filter(hasConfirmedHeadcount);
  return {
    confirmedHeadcounts: confirmed.length,
    withSourceText: confirmed.filter((entry) => sourceTextFor(entry, quotes).length > 0).length,
  };
}
