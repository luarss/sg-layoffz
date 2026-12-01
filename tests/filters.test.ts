import { describe, it, expect } from 'vitest';
import {
  EMPTY_FILTERS,
  Period,
  applyFilters,
  availableStatuses,
  decodePeriod,
  decodeStatusFilter,
  encodePeriod,
} from '../src/lib/filters';
import { LayoffEntry } from '../src/lib/types';

function entry(over: Partial<LayoffEntry> = {}): LayoffEntry {
  return {
    company: 'Acme',
    date_announced: '2026-05-01',
    date_reported: '2026-05-01',
    jobs_cut_sg: null,
    jobs_cut_global: null,
    pct_workforce: null,
    industry: 'Tech',
    source_link: 'https://www.example.com/1',
    notes: '',
    status: 'confirmed',
    event_id: 'acme-2026-05',
    ...over,
  };
}

const NOW = new Date(2026, 11, 1);

describe('period encoding', () => {
  const periods: Period[] = [{ kind: 'all' }, { kind: 'year', year: 2026 }, { kind: 'months', months: 6 }];

  it.each(periods)('round-trips %o', (period) => {
    expect(decodePeriod(encodePeriod(period))).toEqual(period);
  });

  it('falls back to all time on an unknown value', () => {
    expect(decodePeriod('year:abc')).toEqual({ kind: 'all' });
    expect(decodePeriod('decade:1')).toEqual({ kind: 'all' });
  });
});

describe('applyFilters', () => {
  const rows = [
    entry({ event_id: 'old', date_announced: '2025-03-10' }),
    entry({ event_id: 'last-dec', date_announced: '2025-12-20' }),
    entry({ event_id: 'recent', date_announced: '2026-09-02' }),
  ];

  it('filters by calendar year', () => {
    const out = applyFilters(rows, { ...EMPTY_FILTERS, period: { kind: 'year', year: 2026 } }, NOW);
    expect(out.map((r) => r.event_id)).toEqual(['recent']);
  });

  it('filters by a recent window that crosses a year boundary', () => {
    const out = applyFilters(rows, { ...EMPTY_FILTERS, period: { kind: 'months', months: 12 } }, NOW);
    expect(out.map((r) => r.event_id)).toEqual(['last-dec', 'recent']);
  });

  it('filters status by event, keeping every row of a matching event', () => {
    const mixed = [
      entry({ event_id: 'e1', status: 'rumored' }),
      entry({ event_id: 'e1', status: 'confirmed', source_link: 'https://www.example.com/2' }),
      entry({ event_id: 'e2', status: 'rumored', company: 'Globex' }),
      entry({ event_id: 'e3', status: 'expired', company: 'Initech' }),
    ];
    const byStatus = (status: string) =>
      applyFilters(mixed, { ...EMPTY_FILTERS, status: decodeStatusFilter(status) }, NOW).map((r) => r.event_id);

    expect(byStatus('confirmed')).toEqual(['e1', 'e1']);
    expect(byStatus('rumored')).toEqual(['e2']);
    expect(byStatus('expired')).toEqual(['e3']);
    expect(byStatus('nonsense')).toHaveLength(4);
    expect(availableStatuses(mixed)).toEqual(['confirmed', 'rumored', 'expired']);
  });

  it('matches search against company, industry and notes', () => {
    const out = applyFilters(
      [entry({ notes: 'Tuas plant closure' }), entry({ event_id: 'b', company: 'Globex' })],
      { ...EMPTY_FILTERS, search: ' tuas ' },
      NOW
    );
    expect(out).toHaveLength(1);
  });
});
