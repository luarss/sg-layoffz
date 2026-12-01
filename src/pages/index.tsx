import { GetStaticProps } from 'next';
import { readCsv } from '@/lib/csv';
import { computeStats } from '@/lib/stats';
import { loadMomBenchmark, buildBenchmarkComparison, BenchmarkComparisonRow } from '@/lib/momBenchmark';
import { INDUSTRIES, LayoffEntry } from '@/lib/types';
import { groupByCompany, companySlugsByName } from '@/lib/companies';
import Layout from '@/components/Layout';
import Headline, { ENTRIES_SECTION_ID } from '@/components/Headline';
import FiltersBar from '@/components/FiltersBar';
import ShareBar from '@/components/ShareBar';
import { Filters, EMPTY_FILTERS, applyFilters, availableStatuses, filtersToQuery, queryToFilters } from '@/lib/filters';
import DataTable from '@/components/DataTable';
import ChartsSection from '@/components/ChartsSection';
import MomBenchmark from '@/components/MomBenchmark';
import { useEffect, useMemo, useState } from 'react';
import { companyKey } from '../../scripts/normalize';

interface HomeProps {
  entries: LayoffEntry[];
  years: number[];
  latestYear: number | null;
  globalLatestDate: string;
  momComparison: BenchmarkComparisonRow[];
  companySlugs: Record<string, string>;
  description: string;
}

export default function Home({
  entries,
  years,
  latestYear,
  globalLatestDate,
  momComparison,
  companySlugs,
  description,
}: HomeProps) {
  const defaultFilters = useMemo<Filters>(
    () => ({
      ...EMPTY_FILTERS,
      period: latestYear !== null ? { kind: 'year', year: latestYear } : EMPTY_FILTERS.period,
    }),
    [latestYear]
  );
  const [filters, setFilters] = useState<Filters>(defaultFilters);
  const [urlLoaded, setUrlLoaded] = useState(false);

  const statuses = useMemo(() => availableStatuses(entries), [entries]);

  useEffect(() => {
    setFilters(queryToFilters(window.location.search, defaultFilters, { industries: INDUSTRIES, statuses, years }));
    setUrlLoaded(true);
  }, [defaultFilters, statuses, years]);

  useEffect(() => {
    if (!urlLoaded) return;
    const query = filtersToQuery(filters, defaultFilters);
    const url = `${window.location.pathname}${query ? `?${query}` : ''}${window.location.hash}`;
    window.history.replaceState({ ...window.history.state, url, as: url }, '', url);
  }, [filters, urlLoaded, defaultFilters]);

  const filtered = useMemo(() => applyFilters(entries, filters), [entries, filters]);
  const stats = useMemo(() => computeStats(filtered), [filtered]);

  return (
    <Layout lastUpdated={globalLatestDate} description={description} path="/">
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
          <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-4 mb-3">
            <h2 id="entries-heading" className="text-base font-semibold text-gray-900">Entries</h2>
            <FiltersBar filters={filters} years={years} statuses={statuses} onChange={setFilters} />
          </div>
          <div className="mb-6 flex lg:justify-end">
            <ShareBar />
          </div>
          <DataTable entries={filtered} companySlugs={companySlugs} />
        </section>
      </div>
    </Layout>
  );
}

function describeYear(entries: LayoffEntry[], year: number | null): string {
  const scoped = year === null ? entries : entries.filter((e) => e.date_announced.startsWith(`${year}-`));
  const stats = computeStats(scoped);
  const when = year === null ? 'to date' : `in ${year}`;
  return (
    `${stats.totalJobsCut.toLocaleString('en-SG')} confirmed Singapore jobs cut at ` +
    `${stats.totalCompanies.toLocaleString('en-SG')} companies ${when}, compiled from public news reports. ` +
    'Every event links its source.'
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
    props: {
      entries,
      years,
      latestYear,
      globalLatestDate,
      momComparison,
      companySlugs: companySlugsByName(groupByCompany(entries, companyKey)),
      description: describeYear(entries, latestYear),
    },
  };
};
