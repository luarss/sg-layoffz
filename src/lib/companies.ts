import { LayoffEntry } from './types';
import { getEventKey, groupEntriesByEvent } from './groupEvents';

export type CompanyKeyFn = (company: string) => string;

export interface CompanyGroup {
  slug: string;
  name: string;
  otherNames: string[];
  primaryNames: string[];
  entries: LayoffEntry[];
}

export function slugify(key: string): string {
  return key
    .toLowerCase()
    .replace(/&/g, ' and ')
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '');
}

function displayName(names: string[], keyOf: CompanyKeyFn): string {
  const counts = new Map<string, number>();
  for (const name of names) counts.set(name, (counts.get(name) ?? 0) + 1);
  const isCanonical = (name: string) => name.toLowerCase() === keyOf(name);
  return [...counts.entries()].sort(
    (a, b) =>
      b[1] - a[1] ||
      Number(isCanonical(b[0])) - Number(isCanonical(a[0])) ||
      a[0].localeCompare(b[0])
  )[0][0];
}

function rowsByEvent(entries: LayoffEntry[]): LayoffEntry[][] {
  const events = new Map<string, LayoffEntry[]>();
  entries.forEach((entry, index) => {
    const key = getEventKey(entry, index);
    events.set(key, [...(events.get(key) ?? []), entry]);
  });
  return [...events.values()];
}

export function groupByCompany(entries: LayoffEntry[], keyOf: CompanyKeyFn): CompanyGroup[] {
  const bySlug = new Map<string, { primaryNames: string[]; rows: LayoffEntry[] }>();
  for (const eventRows of rowsByEvent(entries)) {
    const primaryName = groupEntriesByEvent(eventRows)[0].company;
    const slug = slugify(keyOf(primaryName));
    if (!slug) continue;
    const group = bySlug.get(slug) ?? { primaryNames: [], rows: [] };
    group.primaryNames.push(primaryName);
    group.rows.push(...eventRows);
    bySlug.set(slug, group);
  }
  return [...bySlug.entries()].map(([slug, { primaryNames, rows }]) => {
    const name = displayName(primaryNames, keyOf);
    const otherNames = [...new Set(rows.map((row) => row.company))].filter((other) => other !== name).sort();
    return { slug, name, otherNames, primaryNames: [...new Set(primaryNames)], entries: rows };
  });
}

export function companySlugsByName(groups: CompanyGroup[]): Record<string, string> {
  const slugs: Record<string, string> = {};
  for (const group of groups) {
    for (const name of group.primaryNames) slugs[name] = group.slug;
  }
  return slugs;
}
