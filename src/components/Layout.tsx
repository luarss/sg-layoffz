import Head from 'next/head';
import Link from 'next/link';
import { ReactNode } from 'react';
import { DATA_CSV_PATH, FEED_PATH, SITE_NAME, SITE_TITLE, SITE_URL, absoluteUrl } from '@/lib/site';

interface LayoutProps {
  children: ReactNode;
  lastUpdated?: string;
  title?: string;
  description?: string;
  path?: string;
}

const DEFAULT_DESCRIPTION = 'Tracking layoffs and retrenchments across Singapore companies.';
const OG_IMAGE_URL = absoluteUrl('/og.png');
const OG_IMAGE_ALT = `${SITE_NAME}: ${SITE_TITLE}. Publicly reported layoffs and retrenchments, counted by Singapore headcount.`;

export default function Layout({
  children,
  lastUpdated,
  title,
  description = DEFAULT_DESCRIPTION,
  path,
}: LayoutProps) {
  const pageTitle = title ? `${title} — ${SITE_NAME}` : `${SITE_NAME} — ${SITE_TITLE}`;
  const canonical = SITE_URL && path !== undefined ? absoluteUrl(path) : null;

  return (
    <>
      <Head>
        <title>{pageTitle}</title>
        <meta name="description" content={description} />
        <meta property="og:site_name" content={SITE_NAME} />
        <meta property="og:type" content="website" />
        <meta property="og:title" content={pageTitle} />
        <meta property="og:description" content={description} />
        <meta property="og:image" content={OG_IMAGE_URL} />
        <meta property="og:image:width" content="1200" />
        <meta property="og:image:height" content="630" />
        <meta property="og:image:alt" content={OG_IMAGE_ALT} />
        <meta name="twitter:card" content="summary_large_image" />
        <meta name="twitter:title" content={pageTitle} />
        <meta name="twitter:description" content={description} />
        <meta name="twitter:image" content={OG_IMAGE_URL} />
        <meta name="twitter:image:alt" content={OG_IMAGE_ALT} />
        {canonical && <meta property="og:url" content={canonical} />}
        {canonical && <link rel="canonical" href={canonical} />}
        <link rel="alternate" type="application/rss+xml" title={`${SITE_NAME} — new events`} href={FEED_PATH} />
        <meta name="viewport" content="width=device-width, initial-scale=1" />
        <link rel="icon" href="/favicon.ico" sizes="16x16 32x32 48x48" />
        <link rel="icon" href="/icon.svg" type="image/svg+xml" />
      </Head>

      <div className="min-h-screen flex flex-col">
        <header className="sticky top-0 z-50 bg-white/95 backdrop-blur-sm border-b border-gray-100">
          <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8">
            <div className="flex items-center justify-between h-14">
              <Link href="/" className="text-base font-semibold tracking-tight text-gray-900">
                sg-layoffz
              </Link>
              <nav className="flex items-center gap-6">
                <Link href="/" className="text-sm text-gray-600 hover:text-gray-900 transition-colors">
                  Data
                </Link>
                <Link href="/about" className="text-sm text-gray-600 hover:text-gray-900 transition-colors">
                  About
                </Link>
              </nav>
            </div>
          </div>
        </header>

        <main className="flex-1">{children}</main>

        <footer className="mt-24">
          <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 pb-8">
            <div className="border-t border-gray-100 pt-8 flex flex-col sm:flex-row sm:items-baseline sm:justify-between gap-2">
              <div className="text-sm text-gray-500">
                Built with ❤️ by{' '}
                <a
                  href="https://github.com/luarss"
                  target="_blank"
                  rel="noopener noreferrer"
                  className="text-gray-900 font-medium hover:underline"
                >
                  luarss
                </a>
              </div>
              <div className="text-xs text-gray-500 flex flex-col sm:flex-row gap-1 sm:gap-4">
                <span>
                  <a href={DATA_CSV_PATH} className="underline hover:text-gray-900">Download data</a>
                  {' · '}
                  <a href={FEED_PATH} className="underline hover:text-gray-900">RSS feed</a>
                </span>
                <span>Data sourced from public news reports. Not affiliated with any government agency.</span>
                {lastUpdated && <span>Last updated: {lastUpdated}</span>}
              </div>
            </div>
          </div>
        </footer>
      </div>
    </>
  );
}
