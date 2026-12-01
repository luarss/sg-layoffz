import { GetStaticProps } from 'next';
import { readCsv } from '@/lib/csv';
import { computeStats } from '@/lib/stats';
import { loadMomBenchmark, buildBenchmarkComparison, BenchmarkComparisonRow } from '@/lib/momBenchmark';
import { LayoffEntry } from '@/lib/types';
import Layout from '@/components/Layout';
import Headline, { ENTRIES_SECTION_ID } from '@/components/Headline';
import FiltersBar from '@/components/FiltersBar';
import { Filters, EMPTY_FILTERS, applyFilters, availableStatuses } from '@/lib/filters';
import DataTable from '@/components/DataTable';
import ChartsSection from '@/components/ChartsSection';
import MomBenchmark from '@/components/MomBenchmark';
import { useMemo, useState } from 'react';

interface HomeProps {
  entries: LayoffEntry[];
  years: number[];
  latestYear: number | null;
  globalLatestDate: string;
  momComparison: BenchmarkComparisonRow[];
}

export default function Home({ entries, years, latestYear, globalLatestDate, momComparison }: HomeProps) {
  const [filters, setFilters] = useState<Filters>({
    ...EMPTY_FILTERS,
    period: latestYear !== null ? { kind: 'year', year: latestYear } : EMPTY_FILTERS.period,
  });

  const filtered = useMemo(() => applyFilters(entries, filters), [entries, filters]);
  const statuses = useMemo(() => availableStatuses(entries), [entries]);
  const stats = useMemo(() => computeStats(filtered), [filtered]);

  return (
    <Layout lastUpdated={globalLatestDate}>
      <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 pt-12 sm:pt-16 space-y-16 sm:space-y-20">
        <div className="space-y-8">
          <div>
            <h1 className="text-2xl sm:text-3xl font-semibold tracking-tight text-gray-900">Singapore Layoff Tracker</h1>
            <p className="mt-2 max-w-prose text-sm text-gray-500">
              Tracking layoff and retrenchment events at Singapore-based companies. Data sourced from public news reports.
            </p>
          </div>
          <Headline
            jobsCut={stats.totalJobsCut}
            companies={stats.totalCompanies}
            undisclosedEvents={stats.undisclosedEvents}
            period={filters.period}
            years={years}
            onPeriodChange={(period) => setFilters({ ...filters, period })}
          />
        </div>

        {stats.monthlyBreakdown.length > 0 && <ChartsSection stats={stats} />}

        {momComparison.length > 0 && <MomBenchmark comparison={momComparison} />}

        <section
          id={ENTRIES_SECTION_ID}
          aria-labelledby="entries-heading"
          className="border-t border-gray-200 pt-6 scroll-mt-16"
        >
          <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-4 mb-6">
            <h2 id="entries-heading" className="text-base font-semibold text-gray-900">Entries</h2>
            <FiltersBar filters={filters} years={years} statuses={statuses} onChange={setFilters} />
          </div>
          <DataTable entries={filtered} />
        </section>
      </div>
    </Layout>
  );
}

export const getStaticProps: GetStaticProps<HomeProps> = async () => {
  const entries = readCsv('layoffs.csv').sort(
    (a, b) => b.date_announced.localeCompare(a.date_announced),
  );

  const yearSet = new Set<number>();
  for (const e of entries) {
    const y = parseInt(e.date_announced.slice(0, 4), 10);
    if (!Number.isNaN(y)) yearSet.add(y);
  }
  const years = [...yearSet].sort((a, b) => b - a);
  const latestYear = years[0] ?? null;
  const globalLatestDate = entries[0]?.date_announced ?? '';

  // The MOM benchmark spans multiple years, so compare it against all-time tracker
  // stats rather than a year-filtered view. Computed here (server-side) so the
  // fs-based CSV loader never enters the client bundle.
  const allTimeStats = computeStats(entries);
  const momComparison = buildBenchmarkComparison(
    allTimeStats.monthlyBreakdown,
    loadMomBenchmark(),
  );

  return {
    props: { entries, years, latestYear, globalLatestDate, momComparison },
  };
};
