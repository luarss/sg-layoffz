import { describe, it, expect } from 'vitest';
import { findCoverageGaps, median, monthlyEventCounts, shiftMonth } from '../scripts/coverage-alarm';
import { blockingRegressions, findCoverageWarnings, newWarnings, warningFingerprint } from '../scripts/validate';
import { LayoffEntry } from '../src/lib/types';

function row(date: string, index: number, over: Partial<LayoffEntry> = {}): LayoffEntry {
  return {
    company: `Company ${date} ${index}`,
    date_announced: date,
    date_reported: date,
    jobs_cut_sg: null,
    jobs_cut_global: null,
    pct_workforce: null,
    industry: 'Tech',
    source_link: `https://www.straitstimes.com/${date}/${index}`,
    notes: '',
    status: 'confirmed',
    event_id: `company-${date}-${index}`,
    ...over,
  };
}

function rowsPerMonth(counts: Record<string, number>): LayoffEntry[] {
  return Object.entries(counts).flatMap(([month, count]) =>
    Array.from({ length: count }, (_, i) => row(`${month}-15`, i))
  );
}

describe('month helpers', () => {
  it('shifts months across year boundaries', () => {
    expect(shiftMonth('2026-01', -1)).toBe('2025-12');
    expect(shiftMonth('2025-11', 3)).toBe('2026-02');
  });

  it('takes the middle value, averaging the two middles for even lengths', () => {
    expect(median([112, 83, 164])).toBe(112);
    expect(median([1, 2, 3, 4])).toBe(2.5);
  });

  it('counts each event once, in the month it was first announced', () => {
    const counts = monthlyEventCounts([
      row('2026-09-10', 1, { event_id: 'ubisoft-2026-09' }),
      row('2026-09-20', 2, { event_id: 'ubisoft-2026-09' }),
      row('2026-10-05', 3, { event_id: 'ubisoft-2026-09' }),
      row('2026-10-06', 4),
    ]);
    expect([...counts].sort()).toEqual([['2026-09', 1], ['2026-10', 1]]);
  });

  it('counts rows without an event_id individually', () => {
    const counts = monthlyEventCounts([row('2026-08-01', 1, { event_id: '' }), row('2026-08-02', 2, { event_id: '' })]);
    expect([...counts]).toEqual([['2026-08', 2]]);
  });

  it('counts events per month and ignores MOM reference rows and malformed dates', () => {
    const counts = monthlyEventCounts([
      row('2026-08-01', 1),
      row('2026-08-20', 2, { status: 'rumored' }),
      row('2026-08-21', 3, { status: 'reference' }),
      row('not-a-date', 4),
    ]);
    expect([...counts]).toEqual([['2026-08', 2]]);
  });
});

describe('findCoverageGaps', () => {
  const history = { '2026-07': 96, '2026-08': 83, '2026-09': 164, '2026-10': 112, '2026-11': 29 };

  it('flags a month below half the trailing three-month median', () => {
    expect(findCoverageGaps(rowsPerMonth(history), '2026-12')).toEqual([
      { month: '2026-11', count: 29, trailingMonths: ['2026-08', '2026-09', '2026-10'], trailingMedian: 112 },
    ]);
  });

  it('does not flag a month at exactly half the trailing median', () => {
    expect(findCoverageGaps(rowsPerMonth({ ...history, '2026-11': 56 }), '2026-12')).toEqual([]);
  });

  it('never flags the current partial month', () => {
    const entries = rowsPerMonth({ ...history, '2026-11': 100, '2026-12': 3 });
    expect(findCoverageGaps(entries, '2026-12')).toEqual([]);
  });

  it('ignores future-dated months', () => {
    const entries = rowsPerMonth({ ...history, '2026-11': 100, '2027-03': 1 });
    expect(findCoverageGaps(entries, '2026-12')).toEqual([]);
  });

  it('treats an empty month as zero rather than skipping it', () => {
    const entries = rowsPerMonth({ '2026-07': 40, '2026-08': 40, '2026-09': 40, '2026-11': 40 });
    expect(findCoverageGaps(entries, '2026-12').map((gap) => gap.month)).toEqual(['2026-10']);
  });

  it('stays quiet when the trailing median is too small to be meaningful', () => {
    expect(findCoverageGaps(rowsPerMonth({ '2025-01': 6, '2025-02': 8, '2025-03': 9, '2025-04': 1 }), '2025-06')).toEqual([]);
  });
});

describe('coverage-gap warnings and the baseline gate', () => {
  const history = { '2026-08': 83, '2026-09': 164, '2026-10': 112, '2026-11': 29 };

  it('fingerprints a gap by month only, so adding rows to a still-low month is not a new warning', () => {
    const before = findCoverageWarnings(rowsPerMonth(history), '2026-12-07');
    const after = findCoverageWarnings(rowsPerMonth({ ...history, '2026-11': 40, '2026-12': 9 }), '2026-12-08');
    expect(before.map(warningFingerprint)).toEqual(['coverage-gap :: 2026-11']);
    expect(newWarnings(after, before)).toEqual([]);
  });

  it('does not block at a month rollover because the baseline is evaluated with the same date', () => {
    const headEntries = rowsPerMonth({ ...history, '2026-11': 100, '2026-12': 10 });
    const todayEntries = rowsPerMonth({ ...history, '2026-11': 100, '2026-12': 12 });
    const baseline = findCoverageWarnings(headEntries, '2027-01-01');
    const current = findCoverageWarnings(todayEntries, '2027-01-01');
    expect(current.map(warningFingerprint)).toEqual(['coverage-gap :: 2026-12']);
    expect(newWarnings(current, baseline)).toEqual([]);
  });

  it('reports a newly low month as advisory and never as a blocking regression', () => {
    const baseline = findCoverageWarnings(rowsPerMonth({ ...history, '2026-11': 100 }), '2026-12-07');
    const current = findCoverageWarnings(rowsPerMonth(history), '2026-12-07');
    expect(newWarnings(current, baseline)).toHaveLength(1);
    expect(blockingRegressions(current, baseline)).toEqual([]);
  });

  it('still blocks on new warnings of every other type', () => {
    const doubleCount = { type: 'double-count' as const, eventIds: ['a', 'b'], rows: [1, 2], identity: 'a + b', message: '' };
    expect(blockingRegressions([doubleCount], [])).toEqual([doubleCount]);
  });
});
