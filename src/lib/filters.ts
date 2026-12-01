import { LayoffEntry } from './types';
import { EntryStatus, STATUS_PRECEDENCE, isEntryStatus } from './entryStatus';
import { getEventKey, rollupEvent } from './groupEvents';

export type Period =
  | { kind: 'all' }
  | { kind: 'year'; year: number }
  | { kind: 'months'; months: number };

export type StatusFilter = EntryStatus | 'all';

export interface Filters {
  search: string;
  industry: string;
  status: StatusFilter;
  period: Period;
}

export const ALL_TIME: Period = { kind: 'all' };

export const EMPTY_FILTERS: Filters = {
  search: '',
  industry: 'all',
  status: 'all',
  period: ALL_TIME,
};

export const RECENT_MONTH_WINDOWS = [6, 12, 24] as const;

export function encodePeriod(period: Period): string {
  if (period.kind === 'year') return `year:${period.year}`;
  if (period.kind === 'months') return `months:${period.months}`;
  return 'all';
}

export function decodePeriod(value: string): Period {
  const [kind, amount] = value.split(':');
  const parsed = Number.parseInt(amount ?? '', 10);
  if (Number.isNaN(parsed)) return ALL_TIME;
  if (kind === 'year') return { kind: 'year', year: parsed };
  if (kind === 'months') return { kind: 'months', months: parsed };
  return ALL_TIME;
}

export function decodeStatusFilter(value: string): StatusFilter {
  return isEntryStatus(value) ? value : 'all';
}

function matchesPeriod(dateAnnounced: string, period: Period, now: Date): boolean {
  if (period.kind === 'year') return dateAnnounced.startsWith(`${period.year}-`);
  if (period.kind === 'months') {
    const cutoff = new Date(now.getFullYear(), now.getMonth() - period.months, 1);
    return !(new Date(dateAnnounced) < cutoff);
  }
  return true;
}

function matchesSearch(entry: LayoffEntry, search: string): boolean {
  if (!search) return true;
  return (
    entry.company.toLowerCase().includes(search) ||
    entry.industry.toLowerCase().includes(search) ||
    Boolean(entry.notes && entry.notes.toLowerCase().includes(search))
  );
}

export function eventStatusByKey(entries: LayoffEntry[]): Map<string, EntryStatus> {
  const rowsByEvent = new Map<string, LayoffEntry[]>();
  entries.forEach((entry, index) => {
    const key = getEventKey(entry, index);
    rowsByEvent.set(key, [...(rowsByEvent.get(key) ?? []), entry]);
  });
  const statuses = new Map<string, EntryStatus>();
  for (const [key, rows] of rowsByEvent) statuses.set(key, rollupEvent(rows).status);
  return statuses;
}

export function availableStatuses(entries: LayoffEntry[]): EntryStatus[] {
  const present = new Set(eventStatusByKey(entries).values());
  return STATUS_PRECEDENCE.filter((status) => present.has(status));
}

export function applyFilters(entries: LayoffEntry[], filters: Filters, now: Date = new Date()): LayoffEntry[] {
  const search = filters.search.trim().toLowerCase();
  const eventStatuses = filters.status === 'all' ? null : eventStatusByKey(entries);

  return entries.filter((entry, index) => {
    if (!matchesSearch(entry, search)) return false;
    if (filters.industry !== 'all' && entry.industry !== filters.industry) return false;
    if (eventStatuses && eventStatuses.get(getEventKey(entry, index)) !== filters.status) return false;
    return matchesPeriod(entry.date_announced, filters.period, now);
  });
}

const QUERY_KEYS = { search: 'q', industry: 'industry', status: 'status', period: 'period' } as const;

export function filtersToQuery(filters: Filters, defaults: Filters): string {
  const params = new URLSearchParams();
  const search = filters.search.trim();
  if (search) params.set(QUERY_KEYS.search, search);
  if (filters.industry !== defaults.industry) params.set(QUERY_KEYS.industry, filters.industry);
  if (filters.status !== defaults.status) params.set(QUERY_KEYS.status, filters.status);
  if (encodePeriod(filters.period) !== encodePeriod(defaults.period)) {
    params.set(QUERY_KEYS.period, encodePeriod(filters.period));
  }
  return params.toString();
}

export interface FilterChoices {
  industries: readonly string[];
  statuses: readonly EntryStatus[];
  years: readonly number[];
}

function isOfferedPeriod(period: Period, choices: FilterChoices): boolean {
  if (period.kind === 'year') return choices.years.includes(period.year);
  if (period.kind === 'months') return (RECENT_MONTH_WINDOWS as readonly number[]).includes(period.months);
  return true;
}

function periodFromQuery(value: string | null, fallback: Period, choices: FilterChoices): Period {
  if (value === null) return fallback;
  const period = decodePeriod(value);
  const wellFormed = encodePeriod(period) === value;
  return wellFormed && isOfferedPeriod(period, choices) ? period : fallback;
}

export function queryToFilters(query: string, defaults: Filters, choices: FilterChoices): Filters {
  const params = new URLSearchParams(query);
  const industry = params.get(QUERY_KEYS.industry);
  const status = decodeStatusFilter(params.get(QUERY_KEYS.status) ?? '');
  return {
    search: params.get(QUERY_KEYS.search) ?? defaults.search,
    industry: industry !== null && choices.industries.includes(industry) ? industry : defaults.industry,
    status: status !== 'all' && choices.statuses.includes(status) ? status : defaults.status,
    period: periodFromQuery(params.get(QUERY_KEYS.period), defaults.period, choices),
  };
}
