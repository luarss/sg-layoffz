import fs from 'node:fs';
import path from 'node:path';
import { describe, it, expect } from 'vitest';
import { assessTriageHealth, formatHealthReport, tallyProviderErrors, type TriageSummary } from '../scripts/triage-health';

const OUTAGE_NOTES =
  'All providers failed: deepseek: 402 Insufficient Balance (request_id: abc) | openrouter: 404 openrouter/owl-alpha is no longer available on OpenRouter';

function failedRow() {
  return { verdict: 'needs_review', provider: 'none', notes: OUTAGE_NOTES };
}

describe('assessTriageHealth', () => {
  it('flags a run where every row failed on every provider', () => {
    const summary: TriageSummary = { total: 3, needs_review: 3, rows: [failedRow(), failedRow(), failedRow()] };
    const health = assessTriageHealth(summary);
    expect(health.healthy).toBe(false);
    expect(health.failedRows).toBe(3);
    expect(health.providerErrors).toEqual([
      'deepseek: 402 Insufficient Balance',
      'openrouter: 404 openrouter/owl-alpha is no longer available on OpenRouter',
    ]);
  });

  it('passes when at least one row reached a provider', () => {
    const summary: TriageSummary = {
      total: 2,
      needs_review: 1,
      rows: [failedRow(), { verdict: 'rejected', provider: 'openrouter', notes: 'not Singapore' }],
    };
    expect(assessTriageHealth(summary).healthy).toBe(true);
  });

  it('passes when every row is needs_review but a provider answered', () => {
    const summary: TriageSummary = {
      total: 2,
      needs_review: 2,
      rows: [
        { verdict: 'needs_review', provider: 'deepseek', notes: 'ambiguous' },
        { verdict: 'needs_review', provider: 'deepseek', notes: 'ambiguous' },
      ],
    };
    expect(assessTriageHealth(summary).healthy).toBe(true);
  });

  it('passes on an empty queue', () => {
    expect(assessTriageHealth({ total: 0, needs_review: 0, rows: [] }).healthy).toBe(true);
  });

  it('flags the 2026-12-03 outage summary', () => {
    const fixture = path.join(__dirname, 'fixtures', 'llm-triage-summary-outage.json');
    const summary = JSON.parse(fs.readFileSync(fixture, 'utf8')) as TriageSummary;
    const health = assessTriageHealth(summary);
    expect(health.healthy).toBe(false);
    expect(health.failedRows).toBe(36);
  });
});

describe('formatHealthReport', () => {
  it('emits a GitHub error annotation per distinct provider error', () => {
    const lines = formatHealthReport(assessTriageHealth({ total: 1, needs_review: 1, rows: [failedRow()] }));
    expect(lines[0]).toMatch(/^::error::LLM triage had no working provider: 1\/1/);
    expect(lines).toHaveLength(3);
  });

  it('warns about partial provider failures without failing the run', () => {
    const health = assessTriageHealth({
      total: 2,
      needs_review: 1,
      rows: [failedRow(), { verdict: 'rejected', provider: 'deepseek', notes: 'not Singapore' }],
    });
    const lines = formatHealthReport(health);
    expect(lines[0]).toBe('LLM triage healthy: 1/2 rows reached a provider.');
    expect(lines.slice(1).every((line) => line.startsWith('::warning::'))).toBe(true);
  });

  it('reports a clean run with a single line', () => {
    const health = assessTriageHealth({ total: 1, needs_review: 0, rows: [{ verdict: 'rejected', provider: 'deepseek' }] });
    expect(formatHealthReport(health)).toEqual(['LLM triage healthy: 1/1 rows reached a provider.']);
  });

  it('warns about providers that were skipped on a healthy run, most frequent first', () => {
    const health = assessTriageHealth({
      total: 1,
      needs_review: 0,
      rows: [{ verdict: 'rejected', provider: 'openrouter' }],
      provider_errors: { 'zai: HTTP 400: model not found': 2, 'deepseek: 402 Insufficient Balance': 5 },
    });
    expect(formatHealthReport(health)).toEqual([
      'LLM triage healthy: 1/1 rows reached a provider.',
      '::warning::provider fell through 5x: deepseek: 402 Insufficient Balance',
      '::warning::provider fell through 2x: zai: HTTP 400: model not found',
    ]);
  });
});

describe('tallyProviderErrors', () => {
  it('counts each distinct error across calls, ignoring request ids', () => {
    expect(
      tallyProviderErrors([
        ['deepseek: 402 Insufficient Balance (request_id: a)', 'zai: HTTP 404'],
        ['deepseek: 402 Insufficient Balance (request_id: b)'],
        [],
      ])
    ).toEqual({ 'deepseek: 402 Insufficient Balance': 2, 'zai: HTTP 404': 1 });
  });
});
