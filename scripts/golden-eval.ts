import fs from 'node:fs';
import { LayoffEntry } from '../src/lib/types';
import { isAcceptVerdict } from '../src/lib/verdict';
import { ProviderConfig, callJsonWithChain } from './llm-provider';
import { capTierBySource } from './source-policy';
import { SYSTEM_PROMPT, buildUserPrompt, parseModelVerdict, type ModelVerdict } from './llm-prompt';

export type ExpectedVerdict = 'confirmed' | 'rumored' | 'rejected';

export interface GoldenCase {
  id: string;
  company: string;
  date_announced: string;
  jobs_cut: number | null;
  pct_workforce: number | null;
  source_link: string;
  notes: string;
  expected_verdict: ExpectedVerdict;
  category: string;
  expected_scope: 'singapore' | 'partial' | 'global' | null;
  global_figure: boolean;
  expected_jobs_cut_sg?: number | null;
  source_commit?: string;
}

export interface GoldenResult {
  c: GoldenCase;
  v: ModelVerdict;
}

export interface GoldenGates {
  minCases: number;
  acceptAccuracy: number;
  verdictAccuracy: number;
  tierMatch: number;
  headcountAccuracy: number;
  maxScopeLeaks: number;
}

export const GOLDEN_GATES: GoldenGates = {
  minCases: 150,
  acceptAccuracy: 0.75,
  verdictAccuracy: 0.65,
  tierMatch: 0.75,
  headcountAccuracy: 0.8,
  maxScopeLeaks: 0,
};

export interface Ratio {
  hits: number;
  total: number;
}

export interface GoldenMetrics {
  cases: number;
  accept: Ratio;
  verdict: Ratio;
  tier: Ratio;
  headcount: Ratio;
  scopeRecognised: Ratio;
  scopeExact: Ratio;
  overConfident: GoldenResult[];
  underConfident: GoldenResult[];
  scopeLeaks: GoldenResult[];
  headcountMisses: GoldenResult[];
}

const EVAL_ATTEMPTS_PER_PROVIDER = 3;

export function loadGoldenCases(path = `${process.cwd()}/data/eval-golden.json`): GoldenCase[] {
  return (JSON.parse(fs.readFileSync(path, 'utf-8')) as { cases: GoldenCase[] }).cases;
}

export function goldenToEntry(c: GoldenCase): LayoffEntry {
  return {
    company: c.company,
    date_announced: c.date_announced,
    date_reported: c.date_announced,
    jobs_cut_sg: c.global_figure ? null : c.jobs_cut,
    jobs_cut_global: c.global_figure ? c.jobs_cut : null,
    pct_workforce: c.pct_workforce,
    industry: 'Other',
    source_link: c.source_link,
    notes: c.notes,
    status: 'confirmed',
    event_id: '',
  };
}

function allProvidersFailedVerdict(entry: LayoffEntry): ModelVerdict {
  return {
    verdict: 'needs_review',
    confidence: 'low',
    company: entry.company,
    industry: 'Other',
    date_announced: entry.date_announced,
    date_reported: entry.date_reported,
    jobs_cut_sg: null,
    jobs_cut_global: null,
    pct_workforce: null,
    event_id: null,
    notes: 'All providers failed',
  };
}

export async function evaluateEntry(
  chain: ProviderConfig[],
  entry: LayoffEntry,
  wait?: (ms: number) => Promise<void>
): Promise<ModelVerdict> {
  const { value } = await callJsonWithChain(chain, {
    system: SYSTEM_PROMPT,
    user: buildUserPrompt(entry),
    parse: (raw) => parseModelVerdict(raw)?.verdict ?? null,
    attempts: EVAL_ATTEMPTS_PER_PROVIDER,
    log: () => {},
    wait,
  });
  return value ? capTierBySource(value, entry.source_link) : allProvidersFailedVerdict(entry);
}

export interface GoldenRunOptions {
  concurrency?: number;
  onProgress?: (done: number) => void;
  wait?: (ms: number) => Promise<void>;
}

export async function runGoldenCases(
  chain: ProviderConfig[],
  cases: GoldenCase[],
  options: GoldenRunOptions = {}
): Promise<GoldenResult[]> {
  const concurrency = options.concurrency ?? 3;
  const results: GoldenResult[] = [];
  for (let i = 0; i < cases.length; i += concurrency) {
    const batch = cases.slice(i, i + concurrency);
    const verdicts = await Promise.all(batch.map((c) => evaluateEntry(chain, goldenToEntry(c), options.wait)));
    batch.forEach((c, j) => results.push({ c, v: verdicts[j] }));
    options.onProgress?.(results.length);
  }
  return results;
}

function ratio(rows: GoldenResult[], isHit: (row: GoldenResult) => boolean): Ratio {
  return { hits: rows.filter(isHit).length, total: rows.length };
}

export function ratioValue(r: Ratio): number {
  return r.total === 0 ? 1 : r.hits / r.total;
}

function bothAccepted(rows: GoldenResult[]): GoldenResult[] {
  return rows.filter((r) => isAcceptVerdict(r.c.expected_verdict) && isAcceptVerdict(r.v.verdict));
}

function isHeadcountScored(row: GoldenResult): boolean {
  return row.c.expected_jobs_cut_sg !== undefined;
}

function headcountMatches(row: GoldenResult): boolean {
  return (row.v.jobs_cut_sg ?? null) === (row.c.expected_jobs_cut_sg ?? null);
}

export function scoreGolden(results: GoldenResult[]): GoldenMetrics {
  const accepted = bothAccepted(results);
  const headcountRows = accepted.filter(isHeadcountScored);
  const globalCases = results.filter((r) => r.c.global_figure);
  return {
    cases: results.length,
    accept: ratio(results, (r) => isAcceptVerdict(r.v.verdict) === isAcceptVerdict(r.c.expected_verdict)),
    verdict: ratio(results, (r) => r.v.verdict === r.c.expected_verdict),
    tier: ratio(accepted, (r) => r.v.verdict === r.c.expected_verdict),
    headcount: ratio(headcountRows, headcountMatches),
    scopeRecognised: ratio(globalCases, (r) => r.v.headcount_scope === 'global' || r.v.headcount_scope === 'partial'),
    scopeExact: ratio(
      results.filter((r) => r.c.expected_scope != null),
      (r) => r.v.headcount_scope === r.c.expected_scope
    ),
    overConfident: accepted.filter((r) => r.c.expected_verdict === 'rumored' && r.v.verdict === 'confirmed'),
    underConfident: accepted.filter((r) => r.c.expected_verdict === 'confirmed' && r.v.verdict === 'rumored'),
    scopeLeaks: globalCases.filter((r) => r.v.verdict === 'confirmed' && r.v.headcount_scope === 'singapore'),
    headcountMisses: headcountRows.filter((r) => !headcountMatches(r)),
  };
}

function percent(value: number): string {
  return `${(value * 100).toFixed(1)}%`;
}

function belowFloor(label: string, r: Ratio, floor: number): string[] {
  const value = ratioValue(r);
  return value < floor ? [`${label} ${percent(value)} < ${percent(floor)}`] : [];
}

export function goldenGateFailures(metrics: GoldenMetrics, gates: GoldenGates = GOLDEN_GATES): string[] {
  const failures: string[] = [];
  if (metrics.cases < gates.minCases) failures.push(`golden set has ${metrics.cases} cases < ${gates.minCases}`);
  failures.push(...belowFloor('accept accuracy', metrics.accept, gates.acceptAccuracy));
  failures.push(...belowFloor('verdict accuracy', metrics.verdict, gates.verdictAccuracy));
  failures.push(...belowFloor('tier match', metrics.tier, gates.tierMatch));
  failures.push(...belowFloor('headcount accuracy', metrics.headcount, gates.headcountAccuracy));
  if (metrics.scopeLeaks.length > gates.maxScopeLeaks) {
    failures.push(`${metrics.scopeLeaks.length} global-figure leak(s) > ${gates.maxScopeLeaks}`);
  }
  return failures;
}
