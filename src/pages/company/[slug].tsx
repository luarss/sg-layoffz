import { GetStaticPaths, GetStaticProps } from 'next';
import Link from 'next/link';
import { readCsv } from '@/lib/csv';
import { computeStats } from '@/lib/stats';
import { CompanyGroup, groupByCompany } from '@/lib/companies';
import { companyPath } from '@/lib/site';
import { LayoffEntry } from '@/lib/types';
import Layout from '@/components/Layout';
import DataTable from '@/components/DataTable';
import { ENTRIES_SECTION_ID } from '@/components/Headline';
import { companyKey } from '../../../scripts/normalize';

interface CompanyPageProps {
  slug: string;
  name: string;
  otherNames: string[];
  entries: LayoffEntry[];
  summary: string;
  jobsCut: number;
  confirmedEvents: number;
  rumoredEvents: number;
  undisclosedEvents: number;
}

function plural(count: number, noun: string): string {
  return `${count.toLocaleString('en-SG')} ${noun}${count === 1 ? '' : 's'}`;
}

function Fact({ value, label }: { value: string; label: string }) {
  return (
    <div className="flex flex-col-reverse">
      <dt className="text-sm text-gray-600">{label}</dt>
      <dd className="text-2xl sm:text-3xl font-bold text-sky-700 tabular-nums">{value}</dd>
    </div>
  );
}

export default function CompanyPage({
  slug,
  name,
  otherNames,
  entries,
  summary,
  jobsCut,
  confirmedEvents,
  rumoredEvents,
  undisclosedEvents,
}: CompanyPageProps) {
  const heading =
    confirmedEvents > 0 ? `${name} layoffs in Singapore` : `${name}: unconfirmed layoff reports in Singapore`;

  return (
    <Layout title={heading} description={summary} path={companyPath(slug)}>
      <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 pt-12 sm:pt-16 space-y-10">
        <div>
          <Link href={`/#${ENTRIES_SECTION_ID}`} className="text-sm text-gray-600 hover:text-gray-900">
            ← All companies
          </Link>
          <h1 className="mt-3 text-2xl sm:text-3xl font-semibold tracking-tight text-gray-900">
            {heading}
          </h1>
          <p className="mt-2 max-w-prose text-sm text-gray-500">{summary}</p>
          {otherNames.length > 0 && (
            <p className="mt-1 text-xs text-gray-500">Also reported as: {otherNames.join(', ')}</p>
          )}
        </div>

        <dl className="flex flex-wrap gap-x-12 gap-y-4">
          <Fact value={jobsCut.toLocaleString('en-SG')} label="confirmed Singapore jobs cut" />
          <Fact value={confirmedEvents.toLocaleString('en-SG')} label={confirmedEvents === 1 ? 'confirmed event' : 'confirmed events'} />
          {rumoredEvents > 0 && <Fact value={rumoredEvents.toLocaleString('en-SG')} label={rumoredEvents === 1 ? 'open rumor' : 'open rumors'} />}
          {undisclosedEvents > 0 && (
            <Fact value={undisclosedEvents.toLocaleString('en-SG')} label="events with undisclosed headcount" />
          )}
        </dl>

        <section aria-labelledby="company-entries-heading" className="border-t border-gray-200 pt-6">
          <h2 id="company-entries-heading" className="text-base font-semibold text-gray-900 mb-6">
            Entries
          </h2>
          <DataTable entries={entries} />
        </section>
      </div>
    </Layout>
  );
}

let cachedCompanies: CompanyGroup[] | null = null;

function loadCompanies(): CompanyGroup[] {
  cachedCompanies ??= groupByCompany(readCsv('layoffs.csv'), companyKey);
  return cachedCompanies;
}

export const getStaticPaths: GetStaticPaths = async () => ({
  paths: loadCompanies().map((company) => ({ params: { slug: company.slug } })),
  fallback: false,
});

export const getStaticProps: GetStaticProps<CompanyPageProps> = async ({ params }) => {
  const company = loadCompanies().find((candidate) => candidate.slug === params?.slug);
  if (!company) return { notFound: true };

  const stats = computeStats(company.entries);
  const eventCount = new Set(company.entries.map((entry) => entry.event_id)).size;
  const unconfirmed = eventCount - stats.totalConfirmed;
  const headcount =
    stats.totalJobsCut > 0
      ? `${stats.totalJobsCut.toLocaleString('en-SG')} confirmed Singapore jobs cut`
      : 'no Singapore headcount disclosed';
  const summary =
    `${plural(stats.totalConfirmed, 'confirmed layoff event')} at ${company.name} in Singapore` +
    (unconfirmed > 0 ? ` and ${plural(unconfirmed, 'unconfirmed report')}` : '') +
    `, ${headcount}. Compiled from public news reports, each with a linked source.`;

  return {
    props: {
      slug: company.slug,
      name: company.name,
      otherNames: company.otherNames,
      entries: company.entries,
      summary,
      jobsCut: stats.totalJobsCut,
      confirmedEvents: stats.totalConfirmed,
      rumoredEvents: stats.totalRumored,
      undisclosedEvents: stats.undisclosedEvents,
    },
  };
};
