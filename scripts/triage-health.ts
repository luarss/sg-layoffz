import fs from 'node:fs';

export const ALL_PROVIDERS_FAILED_PREFIX = 'All providers failed:';

export interface TriageSummaryRow {
  provider?: string;
  verdict?: string;
  notes?: string;
}

export interface TriageSummary {
  run_date?: string;
  total?: number;
  needs_review?: number;
  rows?: TriageSummaryRow[];
}

export interface TriageHealth {
  healthy: boolean;
  total: number;
  failedRows: number;
  providerErrors: string[];
}

function isProviderFailure(row: TriageSummaryRow): boolean {
  return row.provider === 'none' && (row.notes ?? '').startsWith(ALL_PROVIDERS_FAILED_PREFIX);
}

function distinctProviderErrors(rows: TriageSummaryRow[]): string[] {
  const errors = new Set<string>();
  for (const row of rows) {
    const detail = (row.notes ?? '').slice(ALL_PROVIDERS_FAILED_PREFIX.length);
    for (const part of detail.split(' | ')) {
      const normalized = part.replace(/\s*\(request_id: [^)]*\)/g, '').trim();
      if (normalized) errors.add(normalized);
    }
  }
  return [...errors];
}

export function assessTriageHealth(summary: TriageSummary): TriageHealth {
  const rows = summary.rows ?? [];
  const total = summary.total ?? rows.length;
  const failed = rows.filter(isProviderFailure);
  const noWorkingProvider = total > 0 && failed.length === total && summary.needs_review === total;
  return {
    healthy: !noWorkingProvider,
    total,
    failedRows: failed.length,
    providerErrors: distinctProviderErrors(failed),
  };
}

export function formatHealthReport(health: TriageHealth): string[] {
  if (health.healthy) {
    const summaryLine = `LLM triage healthy: ${health.total - health.failedRows}/${health.total} rows reached a provider.`;
    if (health.failedRows === 0) return [summaryLine];
    return [
      summaryLine,
      `::warning::${health.failedRows}/${health.total} rows failed on every provider.`,
      ...health.providerErrors.map((error) => `::warning::${error}`),
    ];
  }
  return [
    `::error::LLM triage had no working provider: ${health.failedRows}/${health.total} rows failed on every provider.`,
    ...health.providerErrors.map((error) => `::error::${error}`),
  ];
}

function main(): void {
  const summaryPath = process.argv[2] ?? 'data/llm-triage-summary.json';
  const summary = JSON.parse(fs.readFileSync(summaryPath, 'utf8')) as TriageSummary;
  const health = assessTriageHealth(summary);
  for (const line of formatHealthReport(health)) console.log(line);
  if (!health.healthy) process.exit(1);
}

if (process.argv[1]?.endsWith('triage-health.ts')) {
  main();
}
