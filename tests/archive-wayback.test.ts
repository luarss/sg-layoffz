import { describe, it, expect } from 'vitest';
import { RateLimited, planAfterFailure } from '../scripts/archive-wayback';

function networkError(code: string): Error {
  return new Error('fetch failed', { cause: { code } });
}

describe('planAfterFailure', () => {
  it('waits out a rate limit while attempts remain', () => {
    const plan = planAfterFailure(new RateLimited('HTTP 429', 30_000), 1);
    expect(plan).toMatchObject({ kind: 'retry', waitMs: 30_000 });
  });

  it('reports a failure when the last attempt is still rate limited', () => {
    const plan = planAfterFailure(new RateLimited('HTTP 429', 30_000), 4);
    expect(plan.kind).toBe('give-up');
  });

  it('retries transient network errors, then gives up with the cause', () => {
    expect(planAfterFailure(networkError('ECONNRESET'), 2)).toMatchObject({ kind: 'retry', waitMs: 10_000 });
    expect(planAfterFailure(networkError('ECONNRESET'), 4)).toEqual({
      kind: 'give-up',
      reason: 'fetch failed (cause: ECONNRESET)',
    });
  });

  it('gives up immediately on any other error', () => {
    expect(planAfterFailure(new Error('no job_id: blocked'), 1)).toEqual({
      kind: 'give-up',
      reason: 'no job_id: blocked',
    });
  });
});
