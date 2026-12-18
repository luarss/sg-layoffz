// Normalise a source URL for duplicate detection: drop the Wayback prefix, tracking
// query strings, and trailing slashes so the same underlying article matches.
// Shared by validate.ts (duplicate-source integrity check) and deduplicate.ts
// (scrape-time isDuplicate) so both sides agree on what "same URL" means.
export function normalizeUrl(url: string): string {
  if (!url) return '';
  let u = url.replace(/^https?:\/\/web\.archive\.org\/web\/\d+\//, '');
  // layoffsg.com/feed identifies each event SOLELY by its ?event= id — the path is
  // always "/feed". Stripping the query (as we do for tracking params below) would
  // collapse every distinct layoffsg event to one URL, producing bogus duplicate-source
  // and cross-file-contradiction warnings for unrelated events. Keep the event id.
  const lsg = u.match(/layoffsg\.com\/feed\?[^#]*\bevent=([0-9a-z]+)/i);
  if (lsg) return `https://layoffsg.com/feed?event=${lsg[1].toLowerCase()}`;
  u = u.replace(/[?#].*$/, '').replace(/\/+$/, '');
  u = u.toLowerCase();
  // Scheme and a leading "www." are cosmetic — the same article served over http vs
  // https, or with vs without a www subdomain, is the same source.
  u = u.replace(/^https?:\/\//, '').replace(/^www\./, '');
  // AMP variants ("/amp" or "amp/" path segments, or a trailing ".amp") render the
  // same article for the mobile AMP pipeline, not a distinct page.
  u = u.replace(/(?:^|\/)amp(?=\/|$)/g, '').replace(/\.amp$/, '');
  // A bare directory-index file is equivalent to its directory.
  u = u.replace(/\/index\.html?$/, '');
  // Re-collapse any doubled or trailing slashes left behind by the strips above.
  u = u.replace(/\/{2,}/g, '/').replace(/\/+$/, '');
  return u;
}

const GOOGLE_NEWS_TRACKING_PARAMS = new Set(['oc', 'hl', 'gl', 'ceid']);
const UNIVERSAL_TRACKING_PARAMS = new Set(['fbclid', 'gclid']);

function hostOf(url: string): string {
  const match = url.match(/^[a-z][a-z0-9+.-]*:\/\/([^/?#]+)/i);
  return match ? match[1].toLowerCase() : '';
}

function isTrackingParam(name: string, host: string): boolean {
  const key = name.toLowerCase();
  if (key.startsWith('utm_') || UNIVERSAL_TRACKING_PARAMS.has(key)) return true;
  return host === 'news.google.com' && GOOGLE_NEWS_TRACKING_PARAMS.has(key);
}

function paramName(pair: string): string {
  const separator = pair.indexOf('=');
  return separator === -1 ? pair : pair.slice(0, separator);
}

export function compactSourceUrl(url: string): string {
  if (!url) return url;
  const host = hostOf(url);
  if (!host || host === 'web.archive.org') return url;
  const fragmentStart = url.indexOf('#');
  const fragment = fragmentStart === -1 ? '' : url.slice(fragmentStart);
  const beforeFragment = fragmentStart === -1 ? url : url.slice(0, fragmentStart);
  const queryStart = beforeFragment.indexOf('?');
  if (queryStart === -1) return url;
  const base = beforeFragment.slice(0, queryStart);
  const kept = beforeFragment
    .slice(queryStart + 1)
    .split('&')
    .filter((pair) => pair !== '' && !isTrackingParam(paramName(pair), host));
  return kept.length > 0 ? `${base}?${kept.join('&')}${fragment}` : `${base}${fragment}`;
}
