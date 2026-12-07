import { LayoffEntry } from '../src/lib/types';

export const COVERAGE_RATIO = 0.5;
export const COVERAGE_TRAILING_MONTHS = 3;
export const COVERAGE_MIN_TRAILING_MEDIAN = 10;

export interface CoverageGap {
  month: string;
  count: number;
  trailingMonths: string[];
  trailingMedian: number;
}

const MONTH_PATTERN = /^\d{4}-\d{2}$/;

function monthOf(date: unknown): string | null {
  const month = String(date ?? '').slice(0, 7);
  return MONTH_PATTERN.test(month) ? month : null;
}

export function shiftMonth(month: string, delta: number): string {
  const [year, monthNumber] = month.split('-').map(Number);
  const index = year * 12 + (monthNumber - 1) + delta;
  return `${Math.floor(index / 12)}-${String((index % 12) + 1).padStart(2, '0')}`;
}

export function median(values: number[]): number {
  const sorted = [...values].sort((a, b) => a - b);
  const middle = Math.floor(sorted.length / 2);
  return sorted.length % 2 === 1 ? sorted[middle] : (sorted[middle - 1] + sorted[middle]) / 2;
}

function eventKey(entry: LayoffEntry, index: number): string {
  return entry.event_id ? `event:${entry.event_id}` : `row:${index}`;
}

function firstMonthPerEvent(entries: LayoffEntry[]): Map<string, string> {
  const firstMonths = new Map<string, string>();
  entries.forEach((entry, index) => {
    if (entry.status === 'reference') return;
    const month = monthOf(entry.date_announced);
    if (!month) return;
    const key = eventKey(entry, index);
    const known = firstMonths.get(key);
    if (!known || month < known) firstMonths.set(key, month);
  });
  return firstMonths;
}

export function monthlyEventCounts(entries: LayoffEntry[]): Map<string, number> {
  const counts = new Map<string, number>();
  for (const month of firstMonthPerEvent(entries).values()) {
    counts.set(month, (counts.get(month) ?? 0) + 1);
  }
  return counts;
}

function completedMonths(counts: Map<string, number>, currentMonth: string): string[] {
  const months = [...counts.keys()].filter((month) => month < currentMonth).sort();
  if (months.length === 0) return [];
  const range: string[] = [];
  for (let month = months[0]; month < currentMonth; month = shiftMonth(month, 1)) range.push(month);
  return range;
}

function trailingWindow(month: string): string[] {
  return Array.from({ length: COVERAGE_TRAILING_MONTHS }, (_, i) => shiftMonth(month, i - COVERAGE_TRAILING_MONTHS));
}

export function findCoverageGaps(entries: LayoffEntry[], currentMonth: string): CoverageGap[] {
  const counts = monthlyEventCounts(entries);
  const countOf = (month: string) => counts.get(month) ?? 0;
  const gaps: CoverageGap[] = [];
  for (const month of completedMonths(counts, currentMonth)) {
    const trailingMonths = trailingWindow(month);
    const trailingMedian = median(trailingMonths.map(countOf));
    if (trailingMedian < COVERAGE_MIN_TRAILING_MEDIAN) continue;
    if (countOf(month) < COVERAGE_RATIO * trailingMedian) {
      gaps.push({ month, count: countOf(month), trailingMonths, trailingMedian });
    }
  }
  return gaps;
}
