import { describe, it, expect } from 'vitest';
import { UNLISTED_SOURCE_NOTE, capTierBySource, isReputableSource } from '../scripts/source-policy';
import type { ModelVerdict } from '../scripts/llm-prompt';

function verdict(over: Partial<ModelVerdict> = {}): ModelVerdict {
  return {
    verdict: 'confirmed',
    confidence: 'high',
    company: 'Flash Coffee',
    industry: 'F&B',
    date_announced: '2026-11-19',
    date_reported: '2026-11-19',
    jobs_cut_sg: null,
    jobs_cut_global: null,
    pct_workforce: null,
    event_id: null,
    notes: 'Shut all 11 Singapore outlets.',
    ...over,
  } as ModelVerdict;
}

describe('isReputableSource', () => {
  it('accepts listed outlets and archived copies of anything', () => {
    expect(isReputableSource('https://www.straitstimes.com/business/x')).toBe(true);
    expect(isReputableSource('https://web.archive.org/web/2026/https://yesdaily.com/x')).toBe(true);
  });

  it('rejects unlisted outlets and empty links', () => {
    expect(isReputableSource('https://www.yesdaily.com/xinwen_54929.html')).toBe(false);
    expect(isReputableSource('')).toBe(false);
  });
});

describe('capTierBySource', () => {
  it('downgrades a confirmed verdict from an unlisted source to rumored and says why', () => {
    const capped = capTierBySource(verdict(), 'https://internationly.com/news/flash-coffee');
    expect(capped.verdict).toBe('rumored');
    expect(capped.notes).toBe(`Shut all 11 Singapore outlets. ${UNLISTED_SOURCE_NOTE}`);
  });

  it('keeps a confirmed verdict from a listed source', () => {
    const original = verdict();
    expect(capTierBySource(original, 'https://www.channelnewsasia.com/x')).toBe(original);
  });

  it('leaves rumored and rejected verdicts alone', () => {
    const rumored = verdict({ verdict: 'rumored' });
    const rejected = verdict({ verdict: 'rejected' });
    expect(capTierBySource(rumored, 'https://yesdaily.com/x')).toBe(rumored);
    expect(capTierBySource(rejected, 'https://yesdaily.com/x')).toBe(rejected);
  });
});
