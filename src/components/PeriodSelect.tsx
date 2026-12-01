'use client';

import { Period, ALL_TIME, RECENT_MONTH_WINDOWS, decodePeriod, encodePeriod } from '@/lib/filters';

interface PeriodSelectProps {
  period: Period;
  years: number[];
  onChange: (period: Period) => void;
  className: string;
}

function recentWindowLabel(months: number): string {
  return months % 12 === 0 && months > 12 ? `Past ${months / 12} years` : `Past ${months} months`;
}

export default function PeriodSelect({ period, years, onChange, className }: PeriodSelectProps) {
  return (
    <select
      value={encodePeriod(period)}
      onChange={(e) => onChange(decodePeriod(e.target.value))}
      aria-label="Filter by time period"
      className={className}
    >
      <option value={encodePeriod(ALL_TIME)}>All time</option>
      <optgroup label="Year">
        {years.map((year) => (
          <option key={year} value={encodePeriod({ kind: 'year', year })}>
            In {year}
          </option>
        ))}
      </optgroup>
      <optgroup label="Recent">
        {RECENT_MONTH_WINDOWS.map((months) => (
          <option key={months} value={encodePeriod({ kind: 'months', months })}>
            {recentWindowLabel(months)}
          </option>
        ))}
      </optgroup>
    </select>
  );
}
