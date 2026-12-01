'use client';

import { INDUSTRIES } from '@/lib/types';
import { ENTRY_STATUS_LABELS, EntryStatus } from '@/lib/entryStatus';
import { Filters, decodeStatusFilter } from '@/lib/filters';
import PeriodSelect from './PeriodSelect';

interface FiltersBarProps {
  filters: Filters;
  years: number[];
  statuses: EntryStatus[];
  onChange: (next: Filters) => void;
}

const SELECT_CLASS =
  'px-3 py-2 border border-gray-300 rounded-lg text-sm bg-white focus:outline-none focus:ring-2 focus:ring-sky-700 focus:border-transparent';

export default function FiltersBar({ filters, years, statuses, onChange }: FiltersBarProps) {
  function update<K extends keyof Filters>(key: K, value: Filters[K]) {
    onChange({ ...filters, [key]: value });
  }

  return (
    <div className="flex flex-col sm:flex-row gap-3 flex-wrap">
      <input
        type="text"
        aria-label="Search entries"
        placeholder="Search company, industry..."
        value={filters.search}
        onChange={(e) => update('search', e.target.value)}
        className="flex-1 min-w-[200px] px-3 py-2 border border-gray-300 rounded-lg text-sm placeholder:text-gray-500 focus:outline-none focus:ring-2 focus:ring-sky-700 focus:border-transparent"
      />

      <select
        value={filters.industry}
        aria-label="Filter by industry"
        onChange={(e) => update('industry', e.target.value)}
        className={SELECT_CLASS}
      >
        <option value="all">All Industries</option>
        {INDUSTRIES.map((ind) => (
          <option key={ind} value={ind}>
            {ind}
          </option>
        ))}
      </select>

      <select
        value={filters.status}
        aria-label="Filter by status"
        onChange={(e) => update('status', decodeStatusFilter(e.target.value))}
        className={SELECT_CLASS}
      >
        <option value="all">All Status</option>
        {statuses.map((status) => (
          <option key={status} value={status}>
            {ENTRY_STATUS_LABELS[status]}
          </option>
        ))}
      </select>

      <PeriodSelect
        period={filters.period}
        years={years}
        onChange={(period) => update('period', period)}
        className={SELECT_CLASS}
      />
    </div>
  );
}
