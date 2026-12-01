import fs from 'node:fs';
import path from 'node:path';
import { readCsv } from '../src/lib/csv';
import { groupByCompany, companySlugsByName } from '../src/lib/companies';
import { buildFeed, buildPublicEvents } from '../src/lib/publicData';
import { DATA_CSV_PATH, DATA_JSON_PATH, FEED_PATH } from '../src/lib/site';
import { todayIso } from '../src/lib/dates';
import { companyKey } from './normalize';
import { siteUrl } from '../site.config';

const PUBLIC_DIR = path.join(process.cwd(), 'public');

function writePublic(publicPath: string, contents: string): void {
  const target = path.join(PUBLIC_DIR, publicPath);
  fs.mkdirSync(path.dirname(target), { recursive: true });
  fs.writeFileSync(target, contents);
}

function main() {
  const entries = readCsv('layoffs.csv');
  const events = buildPublicEvents(entries);
  const slugs = companySlugsByName(groupByCompany(entries, companyKey));

  writePublic(DATA_CSV_PATH, fs.readFileSync(path.join(process.cwd(), 'data', 'layoffs.csv'), 'utf-8'));
  writePublic(DATA_JSON_PATH, JSON.stringify({ generated: todayIso(), events }, null, 2) + '\n');
  writePublic(FEED_PATH, buildFeed(events, (company) => slugs[company], siteUrl));

  console.log(`Exported ${entries.length} rows / ${events.length} events to public/ (site url: ${siteUrl || 'unset'})`);
}

main();
