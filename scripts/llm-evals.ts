// Benchmark suite that measures LLM classification accuracy against historical data.
// Samples entries from layoffs.csv (expected: accept) and rejected.csv (expected: reject),
// runs each through the LLM evaluator, and reports precision / recall / F1.
// Uses the same provider chain, prompt and parser as llm-triage.ts (see ./llm-provider, ./llm-prompt).
//
// Usage:
//   DEEPSEEK_API_KEY=sk-... npm run eval:llm
//   DEEPSEEK_API_KEY=sk-... npm run eval:llm -- --samples 10  (10 from each category)
//   DEEPSEEK_API_KEY=sk-... npm run eval:llm -- --golden     (frozen curated set, gated)

import { readCsv } from '../src/lib/csv';
import { LayoffEntry } from '../src/lib/types';
import { getProviderChain, describeChain } from './llm-provider';
import { type ModelVerdict } from './llm-prompt';
import {
  evaluateEntry,
  goldenGateFailures,
  loadGoldenCases,
  runGoldenCases,
  scoreGolden,
  type GoldenMetrics,
  type GoldenResult,
  type Ratio,
} from './golden-eval';
import { VAGUE_COMPANY, HEDGE_NOTES } from './validate';
import { isAcceptVerdict } from '../src/lib/verdict';

// An accept-set row whose own company name is a generic placeholder, or whose
// notes hedge while marked confirmed, fails the project's own integrity checks —
// the LLM is SUPPOSED to reject these. Scoring them as gold "accepts" penalises
// correct behaviour and depresses recall, so we drop them from the accept pool
// (symmetric to the duplicate-rejection filter on the reject set).
function isPollutedAccept(e: LayoffEntry): boolean {
  if (VAGUE_COMPANY.test(e.company || '')) return true;
  if (e.status === 'confirmed' && HEDGE_NOTES.test(e.notes || '')) return true;
  return false;
}

// ---- Eval categories -------------------------------------------------------
// Each category tests a specific rejection/acceptance signal.
// We label rejected.csv entries by which keyword pattern they match.
const EVAL_REJECTION_CATEGORIES: { label: string; test: (e: LayoffEntry) => boolean }[] = [
  {
    label: 'commentary',
    test: (e) =>
      /commentary:|explainer:|deep dive|opinion|analysis|why are there|what could/i.test(
        `${e.company} ${e.notes}`
      ),
  },
  {
    label: 'policy',
    test: (e) =>
      /parliament|mom data|mom to review|manpower minister|ntuc|advance notice|mandatory/i.test(
        `${e.company} ${e.notes}`
      ),
  },
  {
    label: 'personal',
    test: (e) =>
      /i got laid|laid-off tech|i applied to|i had 10|i am tired|retrenched at 22/i.test(
        `${e.company} ${e.notes}`
      ),
  },
  {
    label: 'job-posting',
    test: (e) =>
      /job posting|career|hirevector|hiring|indeed|glassdoor|linkedin/i.test(
        `${e.source_link} ${e.notes}`
      ),
  },
  {
    label: 'statistics',
    test: (e) =>
      /labour market|employment growth|1,270 layoffs|43%|retrenchments rise/i.test(
        `${e.company} ${e.notes}`
      ),
  },
  {
    // Largest rejection category. Covers foreign-operations-only stories and global
    // announcements with no stated Singapore nexus — the same failure mode that caused
    // IKEA and Nestlé false negatives in the last eval run.
    label: 'not-sg',
    test: (e) =>
      /not-sg|no (?:clear )?singapore nexus|no mention of singapore|does not mention.*singapore|no singapore/i.test(
        e.notes ?? ''
      ),
  },
  {
    // Aggregator articles covering many companies at once. The LLM is asked to classify
    // a single event in isolation so these must be rejected.
    label: 'aggregator',
    test: (e) =>
      /aggregator|covering (?:many|multiple) companies|multiple companies|list of.*layoffs|tracker/i.test(
        e.notes ?? ''
      ),
  },
];

function categoriseRejected(e: LayoffEntry): string {
  for (const cat of EVAL_REJECTION_CATEGORIES) {
    if (cat.test(e)) return cat.label;
  }
  return 'other';
}

// ---- Sampling ---------------------------------------------------------------
// Seeded RNG so a run is reproducible (a stable CI signal that doesn't flap from
// random sampling). Override with `--seed <n>`; defaults to a fixed seed.
function mulberry32(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

let rng: () => number = Math.random; // replaced in main() once the seed is known

function sample<T>(arr: T[], n: number): T[] {
  // Fisher–Yates shuffle (the sort-by-random comparator is biased), then take n.
  const a = [...arr];
  for (let i = a.length - 1; i > 0; i--) {
    const j = Math.floor(rng() * (i + 1));
    [a[i], a[j]] = [a[j], a[i]];
  }
  return a.slice(0, Math.min(n, arr.length));
}

function sampleStratified(entries: LayoffEntry[], n: number): { entry: LayoffEntry; category: string }[] {
  const byCategory: Record<string, LayoffEntry[]> = {};
  for (const e of entries) {
    const cat = categoriseRejected(e);
    byCategory[cat] = byCategory[cat] || [];
    byCategory[cat].push(e);
  }

  const cats = Object.keys(byCategory);
  const perCat = Math.max(1, Math.floor(n / cats.length));
  const result: { entry: LayoffEntry; category: string }[] = [];

  for (const cat of cats) {
    for (const entry of sample(byCategory[cat], perCat)) {
      result.push({ entry, category: cat });
    }
  }

  // Fill remaining slots randomly
  const remaining = n - result.length;
  if (remaining > 0) {
    const used = new Set(result.map((r) => r.entry.source_link));
    const extra = entries.filter((e) => !used.has(e.source_link));
    for (const entry of sample(extra, remaining)) {
      result.push({ entry, category: categoriseRejected(entry) });
    }
  }

  return result.slice(0, n);
}

// ---- Metrics ----------------------------------------------------------------
function f1(precision: number, recall: number): number {
  if (precision + recall === 0) return 0;
  return (2 * precision * recall) / (precision + recall);
}

function pct(n: number, d: number): string {
  return d === 0 ? 'n/a' : `${((n / d) * 100).toFixed(1)}%`;
}

function ratioText(r: Ratio): string {
  return `${pct(r.hits, r.total)} (${r.hits}/${r.total})`;
}

function printGoldenMetrics(metrics: GoldenMetrics): void {
  console.log('='.repeat(60));
  console.log('GOLDEN METRICS');
  console.log('='.repeat(60));
  console.log(`  Accept/reject accuracy : ${ratioText(metrics.accept)}`);
  console.log(`  3-way verdict accuracy : ${ratioText(metrics.verdict)}`);
  console.log(`  Tier match (accepted)  : ${ratioText(metrics.tier)}`);
  console.log(`    over-confident  : ${metrics.overConfident.length} (rumored → confirmed)`);
  console.log(`    under-confident : ${metrics.underConfident.length} (confirmed → rumored)`);
  console.log(`  SG headcount accuracy  : ${ratioText(metrics.headcount)}`);
  console.log(`  Scope recognised (global figs) : ${ratioText(metrics.scopeRecognised)}`);
  console.log(`  Scope exact (all labeled)      : ${ratioText(metrics.scopeExact)}`);
  console.log(`  Global-figure leaks (→SG)      : ${metrics.scopeLeaks.length}`);
}

function printGoldenCategories(results: GoldenResult[]): void {
  console.log('\n' + '='.repeat(60));
  console.log('PER-CATEGORY (3-way verdict accuracy)');
  console.log('='.repeat(60));
  for (const category of [...new Set(results.map((r) => r.c.category))].sort()) {
    const rows = results.filter((r) => r.c.category === category);
    const ok = rows.filter((r) => r.v.verdict === r.c.expected_verdict).length;
    console.log(`  ${category.padEnd(22)} ${pct(ok, rows.length).padStart(7)} (${ok}/${rows.length})`);
  }
}

function printGoldenErrors(results: GoldenResult[], metrics: GoldenMetrics): void {
  const errors = results.filter((r) => r.v.verdict !== r.c.expected_verdict);
  if (errors.length > 0) {
    console.log('\n' + '='.repeat(60));
    console.log('ERRORS');
    console.log('='.repeat(60));
    for (const e of errors) {
      console.log(`  [${e.c.expected_verdict} → ${e.v.verdict}] ${e.c.id}: ${e.c.company.slice(0, 60)}`);
    }
  }
  for (const r of metrics.headcountMisses) {
    console.log(`  [headcount ${r.c.expected_jobs_cut_sg} → ${r.v.jobs_cut_sg}] ${r.c.id}`);
  }
  if (metrics.scopeLeaks.length > 0) {
    console.log('\n  Global-figure leaks (confirmed + scoped Singapore):');
    for (const r of metrics.scopeLeaks) console.log(`    - ${r.c.id}: ${r.c.company.slice(0, 60)}`);
  }
}

function printGoldenGate(failures: string[]): void {
  console.log('\n' + '='.repeat(60));
  console.log(failures.length === 0 ? 'Golden eval — ✓ PASS' : 'Golden eval — ✗ FAIL');
  for (const failure of failures) console.log(`  - ${failure}`);
  console.log('='.repeat(60) + '\n');
}

async function runGolden(): Promise<void> {
  const cases = loadGoldenCases();
  const chain = getProviderChain();
  console.log(`\nLLM Golden Eval — chain: ${describeChain(chain)}`);
  console.log(`Frozen set: ${cases.length} curated cases (data/eval-golden.json)\n`);

  const results = await runGoldenCases(chain, cases, {
    onProgress: (done) => process.stdout.write(`\r  Progress: ${done}/${cases.length}`),
  });
  console.log('\n');

  const metrics = scoreGolden(results);
  printGoldenMetrics(metrics);
  printGoldenCategories(results);
  printGoldenErrors(results, metrics);
  const failures = goldenGateFailures(metrics);
  printGoldenGate(failures);
  if (failures.length > 0) process.exit(1);
}

async function main() {
  if (process.argv.includes('--golden')) {
    await runGolden();
    return;
  }

  const samplesArg = process.argv.indexOf('--samples');
  const samplesPerClass = samplesArg !== -1 ? parseInt(process.argv[samplesArg + 1], 10) : 20;

  const seedArg = process.argv.indexOf('--seed');
  const seed = seedArg !== -1 ? parseInt(process.argv[seedArg + 1], 10) : 1234;
  rng = mulberry32(seed);

  const allLayoffs = readCsv('layoffs.csv') as LayoffEntry[];
  const allRejected = readCsv('rejected.csv') as LayoffEntry[];

  // Drop accept rows the project's own integrity checks would reject (vague/
  // anonymized company, or confirmed-but-hedging notes) so the recall metric isn't
  // penalised for the LLM correctly rejecting them.
  const cleanLayoffs = allLayoffs.filter((e) => !isPollutedAccept(e));
  const excludedAccepts = allLayoffs.length - cleanLayoffs.length;

  // Filter rejected entries that look like real data (not job postings which are obvious)
  const withData = allRejected.filter((e) => e.company && e.source_link);

  // Exclude duplicate-rejections from the eval's reject set. These entries ARE real
  // layoffs — they were rejected only for duplicating an already-tracked event. The
  // LLM evaluator classifies one article in isolation and cannot detect duplicates;
  // de-duplication is a separate downstream step (scripts/dedup-layoffs.ts). Scoring
  // the model against them measures something it is not responsible for and is the
  // root cause of most false positives.
  const isDuplicateRejection = (e: LayoffEntry) => /duplicate/i.test(e.notes || '');
  const meaningfulRejected = withData.filter((e) => !isDuplicateRejection(e));
  const excludedDupes = withData.length - meaningfulRejected.length;

  const acceptSample = sample(cleanLayoffs, samplesPerClass);
  const rejectSample = sampleStratified(meaningfulRejected, samplesPerClass);

  const chain = getProviderChain();
  const total = acceptSample.length + rejectSample.length;
  console.log(`\nLLM Eval — chain: ${describeChain(chain)} (seed: ${seed})`);
  console.log(`Samples: ${acceptSample.length} from layoffs.csv, ${rejectSample.length} from rejected.csv`);
  console.log(`Excluded ${excludedAccepts} polluted accepts (vague company / contradictory verdict) from accept pool`);
  console.log(`Excluded ${excludedDupes} duplicate-rejections from reject pool (not LLM-detectable)\n`);

  type EvalRow = {
    entry: LayoffEntry;
    groundTruth: 'accept' | 'reject';
    category: string;
    verdict: ModelVerdict;
    correct: boolean;
  };

  const results: EvalRow[] = [];
  let done = 0;

  async function run(entry: LayoffEntry, groundTruth: 'accept' | 'reject', category: string) {
    const verdict = await evaluateEntry(chain, entry);
    const llmAccepts = isAcceptVerdict(verdict.verdict);
    const correct = groundTruth === 'accept' ? llmAccepts : !llmAccepts;
    results.push({ entry, groundTruth, category, verdict, correct });
    done++;
    process.stdout.write(`\r  Progress: ${done}/${total}`);
  }

  const tasks: Promise<void>[] = [];
  for (const entry of acceptSample) tasks.push(run(entry, 'accept', 'layoff'));
  for (const { entry, category } of rejectSample) tasks.push(run(entry, 'reject', category));

  // Run concurrently with a small concurrency limit to avoid rate limits
  const CONCURRENCY = 3;
  for (let i = 0; i < tasks.length; i += CONCURRENCY) {
    await Promise.all(tasks.slice(i, i + CONCURRENCY));
  }

  console.log('\n');

  // ---- Compute metrics ----
  const tp = results.filter((r) => r.groundTruth === 'accept' && r.correct).length;
  const fp = results.filter((r) => r.groundTruth === 'reject' && !r.correct).length;
  const tn = results.filter((r) => r.groundTruth === 'reject' && r.correct).length;
  const fn = results.filter((r) => r.groundTruth === 'accept' && !r.correct).length;

  const accuracy = (tp + tn) / total;
  const precision = tp / (tp + fp) || 0;
  const recall = tp / (tp + fn) || 0;

  console.log('='.repeat(60));
  console.log('OVERALL METRICS');
  console.log('='.repeat(60));
  console.log(`  Accuracy  : ${pct(tp + tn, total)} (${tp + tn}/${total})`);
  console.log(`  Precision : ${pct(tp, tp + fp)} — of LLM accepts, how many were correct`);
  console.log(`  Recall    : ${pct(tp, tp + fn)} — of real layoffs, how many did LLM catch`);
  console.log(`  F1        : ${(f1(precision, recall) * 100).toFixed(1)}%`);
  console.log(`\n  True Positives  : ${tp}  (correctly accepted)`);
  console.log(`  True Negatives  : ${tn}  (correctly rejected)`);
  console.log(`  False Positives : ${fp}  (incorrectly accepted — noise let through)`);
  console.log(`  False Negatives : ${fn}  (incorrectly rejected — real layoffs missed)`);

  // ---- Per-category breakdown ----
  const categories = [...new Set(results.map((r) => r.category))];
  console.log('\n' + '='.repeat(60));
  console.log('PER-CATEGORY BREAKDOWN (rejection accuracy)');
  console.log('='.repeat(60));
  for (const cat of categories.sort()) {
    const rows = results.filter((r) => r.category === cat);
    const correct = rows.filter((r) => r.correct).length;
    console.log(`  ${cat.padEnd(20)} ${pct(correct, rows.length).padStart(7)}  (${correct}/${rows.length})`);
  }

  // ---- Confirmed-vs-rumored tier accuracy (accept set only) ----
  // The accept/reject metric above collapses confirmed and rumored into one bucket,
  // so a future plan or global-only story scored "confirmed" never registers as an
  // error. This breakdown measures whether the LLM matched the human tier and, more
  // importantly, isolates "over-confident" misses: ground-truth `rumored` that the
  // LLM upgraded to `confirmed`. Those are exactly the rows that inflate the site's
  // confirmed-only totalJobsCut headline (e.g. ANZ/DBS "plans to cut … globally").
  const tierRows = results.filter(
    (r) =>
      r.groundTruth === 'accept' &&
      isAcceptVerdict(r.entry.status) && isAcceptVerdict(r.verdict.verdict)
  );
  const tierMatch = tierRows.filter((r) => r.entry.status === r.verdict.verdict).length;
  const overConfident = tierRows.filter(
    (r) => r.entry.status === 'rumored' && r.verdict.verdict === 'confirmed'
  );
  const underConfident = tierRows.filter(
    (r) => r.entry.status === 'confirmed' && r.verdict.verdict === 'rumored'
  );

  console.log('\n' + '='.repeat(60));
  console.log('TIER ACCURACY (confirmed vs rumored — accepted entries)');
  console.log('='.repeat(60));
  console.log(`  Tier match      : ${pct(tierMatch, tierRows.length)} (${tierMatch}/${tierRows.length})`);
  console.log(`  Over-confident  : ${overConfident.length}  (ground-truth rumored → LLM confirmed)`);
  console.log(`  Under-confident : ${underConfident.length}  (ground-truth confirmed → LLM rumored)`);
  if (overConfident.length > 0) {
    console.log('\n  Over-confident entries (would inflate confirmed totals):');
    for (const r of overConfident) {
      console.log(`    - ${r.entry.company.slice(0, 60)} (${r.entry.date_announced})`);
    }
  }

  // ---- Errors ----
  const errors = results.filter((r) => !r.correct);
  if (errors.length > 0) {
    console.log('\n' + '='.repeat(60));
    console.log('ERRORS (misclassified entries)');
    console.log('='.repeat(60));
    for (const e of errors) {
      const llmSaid = e.verdict.verdict;
      console.log(
        `\n  [${e.groundTruth.toUpperCase()} → LLM said ${llmSaid}] ${e.entry.company.slice(0, 70)}`
      );
      console.log(`    URL: ${e.entry.source_link.slice(0, 80)}`);
      console.log(`    LLM notes: ${e.verdict.notes}`);
    }
  }

  console.log('\n' + '='.repeat(60));
  console.log(`Eval complete — ${accuracy >= 0.85 ? '✓ PASS' : '✗ FAIL'} (threshold: 85% accuracy)`);
  console.log('='.repeat(60) + '\n');

  if (accuracy < 0.85) process.exit(1);
}

main().catch((err) => {
  console.error('Fatal error:', err);
  process.exit(1);
});
