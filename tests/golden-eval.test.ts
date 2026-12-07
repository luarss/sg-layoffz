import { describe, it, expect } from 'vitest';
import {
  GOLDEN_GATES,
  goldenGateFailures,
  loadGoldenCases,
  runGoldenCases,
  scoreGolden,
  type GoldenCase,
  type GoldenResult,
} from '../scripts/golden-eval';
import { injectedProvider, type ChatClient, type ChatProvider } from '../scripts/llm-provider';
import { isAcceptVerdict } from '../src/lib/verdict';

type Answer = (c: GoldenCase) => Record<string, unknown> | Error;

const cases = loadGoldenCases();

function sourceUrlOf(prompt: string): string {
  return /^Source URL: (.*)$/m.exec(prompt)?.[1] ?? '';
}

function scriptedProvider(answer: Answer): ChatProvider {
  const bySource = new Map(cases.map((c) => [c.source_link, c]));
  const client = {
    chat: {
      completions: {
        create: async (params: { messages: { role: string; content: string }[] }) => {
          const user = params.messages.find((m) => m.role === 'user')?.content ?? '';
          const reply = answer(bySource.get(sourceUrlOf(user))!);
          if (reply instanceof Error) throw reply;
          return { choices: [{ message: { content: JSON.stringify(reply) }, finish_reason: 'stop' }] };
        },
      },
    },
  } as unknown as ChatClient;
  return injectedProvider('scripted', client, 'scripted-model');
}

function verdictFor(c: GoldenCase, overrides: Record<string, unknown> = {}): Record<string, unknown> {
  return {
    verdict: c.expected_verdict,
    confidence: 'high',
    company: c.company,
    industry: 'Other',
    date_announced: c.date_announced,
    date_reported: c.date_announced,
    jobs_cut_sg: c.expected_jobs_cut_sg ?? null,
    jobs_cut_global: c.global_figure ? c.jobs_cut : null,
    pct_workforce: null,
    headcount_scope: c.expected_scope ?? 'unknown',
    event_id: null,
    notes: 'scripted',
    rejection_reason: null,
    ...overrides,
  };
}

async function runWith(answer: Answer, subset: GoldenCase[] = cases): Promise<GoldenResult[]> {
  return runGoldenCases([scriptedProvider(answer)], subset, { concurrency: 25, wait: async () => {} });
}

describe('golden set fixture', () => {
  it('holds at least the gated minimum of frozen cases', () => {
    expect(cases.length).toBeGreaterThanOrEqual(GOLDEN_GATES.minCases);
  });

  it('has unique ids and unique source links', () => {
    expect(new Set(cases.map((c) => c.id)).size).toBe(cases.length);
    expect(new Set(cases.map((c) => c.source_link)).size).toBe(cases.length);
  });

  it('covers every verdict and labels headcount only on accepted cases', () => {
    const verdicts = new Set(cases.map((c) => c.expected_verdict));
    expect([...verdicts].sort()).toEqual(['confirmed', 'rejected', 'rumored']);
    const scored = cases.filter((c) => c.expected_jobs_cut_sg !== undefined);
    expect(scored.length).toBeGreaterThan(50);
    expect(scored.every((c) => isAcceptVerdict(c.expected_verdict))).toBe(true);
  });

  it('never expects a global figure to be recorded as a Singapore headcount', () => {
    const globals = cases.filter((c) => c.global_figure && isAcceptVerdict(c.expected_verdict));
    expect(globals.length).toBeGreaterThan(0);
    expect(globals.every((c) => c.expected_jobs_cut_sg === null)).toBe(true);
  });
});

describe('golden gate with injected providers', () => {
  it('passes every gate when the provider matches every label', async () => {
    const metrics = scoreGolden(await runWith((c) => verdictFor(c)));
    expect(metrics.verdict).toEqual({ hits: cases.length, total: cases.length });
    expect(metrics.headcount.hits).toBe(metrics.headcount.total);
    expect(goldenGateFailures(metrics)).toEqual([]);
  });

  it('fails verdict and accept accuracy when the provider rejects everything', async () => {
    const failures = goldenGateFailures(scoreGolden(await runWith((c) => verdictFor(c, { verdict: 'rejected' }))));
    expect(failures.some((f) => f.startsWith('verdict accuracy'))).toBe(true);
    expect(failures.some((f) => f.startsWith('accept accuracy'))).toBe(true);
  });

  it('fails headcount accuracy alone when verdicts are right but headcounts are wrong', async () => {
    const metrics = scoreGolden(await runWith((c) => verdictFor(c, { jobs_cut_sg: 999_999 })));
    expect(metrics.verdict.hits).toBe(cases.length);
    expect(goldenGateFailures(metrics)).toEqual([
      expect.stringMatching(/^headcount accuracy 0\.0% < 80\.0%$/),
    ]);
  });

  it('counts a global figure parked in jobs_cut_sg as a headcount miss', async () => {
    const globals = cases.filter((c) => c.global_figure && isAcceptVerdict(c.expected_verdict));
    const metrics = scoreGolden(await runWith((c) => verdictFor(c, { jobs_cut_sg: c.jobs_cut }), globals));
    expect(metrics.headcount.hits).toBe(0);
    expect(metrics.headcountMisses).toHaveLength(globals.length);
  });

  it('flags confirmed global figures scoped to Singapore as leaks', async () => {
    const globals = cases.filter((c) => c.global_figure);
    const metrics = scoreGolden(
      await runWith((c) => verdictFor(c, { verdict: 'confirmed', headcount_scope: 'singapore' }), globals)
    );
    expect(metrics.scopeLeaks).toHaveLength(globals.length);
    expect(goldenGateFailures(metrics)).toContain(`${globals.length} global-figure leak(s) > 0`);
  });

  it('fails when every provider call errors instead of reporting a pass', async () => {
    const failures = goldenGateFailures(scoreGolden(await runWith(() => new Error('402 Insufficient Balance'))));
    expect(failures.some((f) => f.startsWith('verdict accuracy 0.0%'))).toBe(true);
  });
});

describe('goldenGateFailures thresholds', () => {
  const perfect = () => ({ hits: 10, total: 10 });
  const baseMetrics = () => ({
    cases: GOLDEN_GATES.minCases,
    accept: perfect(),
    verdict: perfect(),
    tier: perfect(),
    headcount: perfect(),
    scopeRecognised: perfect(),
    scopeExact: perfect(),
    overConfident: [],
    underConfident: [],
    scopeLeaks: [],
    headcountMisses: [],
  });

  it('passes at exactly the headcount threshold and fails just below it', () => {
    expect(goldenGateFailures({ ...baseMetrics(), headcount: { hits: 8, total: 10 } })).toEqual([]);
    expect(goldenGateFailures({ ...baseMetrics(), headcount: { hits: 79, total: 100 } })).toEqual([
      'headcount accuracy 79.0% < 80.0%',
    ]);
  });

  it('passes at exactly the verdict threshold and fails just below it', () => {
    expect(goldenGateFailures({ ...baseMetrics(), verdict: { hits: 65, total: 100 } })).toEqual([]);
    expect(goldenGateFailures({ ...baseMetrics(), verdict: { hits: 64, total: 100 } })).toEqual([
      'verdict accuracy 64.0% < 65.0%',
    ]);
  });

  it('fails when the frozen set shrinks below the minimum', () => {
    expect(goldenGateFailures({ ...baseMetrics(), cases: GOLDEN_GATES.minCases - 1 })).toEqual([
      `golden set has ${GOLDEN_GATES.minCases - 1} cases < ${GOLDEN_GATES.minCases}`,
    ]);
  });
});
