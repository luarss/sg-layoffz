import type { ModelVerdict } from './llm-prompt';

export const REPUTABLE_DOMAINS = [
  'straitstimes.com',
  'channelnewsasia.com',
  'businesstimes.com.sg',
  'todayonline.com',
  'mothership.sg',
  'vulcanpost.com',
  'reuters.com',
  'bloomberg.com',
  'ft.com',
  'theonlinecitizen.com',
  'asiaone.com',
  'hrsea.economictimes.indiatimes.com',
  'fintechnews.sg',
  'stomp.sg',
  'ntuc.org.sg',
  'webintravel.com',
  'sg.finance.yahoo.com',
  '36kr.com',
  'news.google.com',
  'citywire.com',
  'law.asia',
  'asiaasset.com',
  'zaobao.com',
  'cnbc.com',
  'afr.com',
  'theedgemalaysia.com',
];

const ARCHIVE_HOSTS = ['web.archive.org', 'archive.ph', 'archive.is'];

export const UNLISTED_SOURCE_NOTE = 'Source not on the reputable-source list, so rumored.';

export function isReputableSource(url: string): boolean {
  if (!url) return false;
  if (ARCHIVE_HOSTS.some((host) => url.includes(host))) return true;
  return REPUTABLE_DOMAINS.some((domain) => url.includes(domain));
}

export function capTierBySource(verdict: ModelVerdict, sourceLink: string): ModelVerdict {
  if (verdict.verdict !== 'confirmed' || isReputableSource(sourceLink)) return verdict;
  const notes = [verdict.notes, UNLISTED_SOURCE_NOTE].filter(Boolean).join(' ');
  return { ...verdict, verdict: 'rumored', notes };
}
