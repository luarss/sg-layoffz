import { afterEach, describe, expect, it, vi } from 'vitest';
import {
  ChatClient,
  ChatProvider,
  DEFAULT_OPENROUTER_MODEL,
  callJsonWithChain,
  getProviderChain,
  rateLimitWaitMs,
} from '../scripts/llm-provider';

describe('getProviderChain', () => {
  afterEach(() => {
    vi.unstubAllEnvs();
  });

  it('defaults OpenRouter to a served free model, not the retired owl-alpha slug', () => {
    vi.stubEnv('LLM_PROVIDER', 'openrouter');
    vi.stubEnv('OPENROUTER_API_KEY', 'test-key');
    vi.stubEnv('OPENROUTER_MODEL', '');
    const [openrouter] = getProviderChain();
    expect(openrouter.model).toBe(DEFAULT_OPENROUTER_MODEL);
    expect(openrouter.model).not.toBe('openrouter/owl-alpha');
    expect(openrouter.model.endsWith(':free')).toBe(true);
  });

  it('honours an OPENROUTER_MODEL override', () => {
    vi.stubEnv('LLM_PROVIDER', 'openrouter');
    vi.stubEnv('OPENROUTER_API_KEY', 'test-key');
    vi.stubEnv('OPENROUTER_MODEL', 'some/other-model');
    expect(getProviderChain()[0].model).toBe('some/other-model');
  });
});

function rateLimitError(headers: Record<string, string> = {}) {
  return Object.assign(new Error('429 Rate limit exceeded: free-models-per-min.'), {
    status: 429,
    headers: new Headers(headers),
  });
}

function fakeProvider(responses: Array<Error | string>): ChatProvider {
  const create = vi.fn(async () => {
    const next = responses.shift();
    if (next instanceof Error) throw next;
    return { choices: [{ finish_reason: 'stop', message: { content: next } }] };
  });
  return { name: 'fake', model: 'fake-model', client: { chat: { completions: { create } } } as unknown as ChatClient };
}

describe('rateLimitWaitMs', () => {
  it('ignores non-429 errors', () => {
    expect(rateLimitWaitMs(Object.assign(new Error('boom'), { status: 500 }), 1)).toBeNull();
    expect(rateLimitWaitMs(new Error('boom'), 1)).toBeNull();
  });

  it('honours retry-after seconds', () => {
    expect(rateLimitWaitMs(rateLimitError({ 'retry-after': '7' }), 1)).toBe(7000);
  });

  it('honours an x-ratelimit-reset epoch in milliseconds', () => {
    const now = 1_800_000_000_000;
    expect(rateLimitWaitMs(rateLimitError({ 'x-ratelimit-reset': String(now + 12_000) }), 1, now)).toBe(12_000);
  });

  it('falls back to capped exponential backoff', () => {
    expect(rateLimitWaitMs(rateLimitError(), 1)).toBe(15_000);
    expect(rateLimitWaitMs(rateLimitError(), 2)).toBe(30_000);
    expect(rateLimitWaitMs(rateLimitError(), 5)).toBe(65_000);
  });
});

describe('callJsonWithChain rate limiting', () => {
  const parse = (raw: string) => JSON.parse(raw) as { ok: boolean };

  it('waits out a 429 and retries the same provider', async () => {
    const wait = vi.fn(async () => {});
    const provider = fakeProvider([rateLimitError({ 'retry-after': '3' }), '{"ok":true}']);
    const result = await callJsonWithChain([provider], { system: 's', user: 'u', parse, wait, log: () => {} });
    expect(result.value).toEqual({ ok: true });
    expect(result.provider).toBe('fake');
    expect(wait).toHaveBeenCalledWith(3000);
  });

  it('gives up after the rate-limit retry budget', async () => {
    const wait = vi.fn(async () => {});
    const provider = fakeProvider([rateLimitError(), rateLimitError(), rateLimitError()]);
    const result = await callJsonWithChain([provider], {
      system: 's',
      user: 'u',
      parse,
      wait,
      rateLimitRetries: 2,
      log: () => {},
    });
    expect(result.value).toBeNull();
    expect(result.errors).toHaveLength(3);
    expect(wait).toHaveBeenCalledTimes(2);
  });

  it('does not wait on non-rate-limit failures', async () => {
    const wait = vi.fn(async () => {});
    const provider = fakeProvider([new Error('500 upstream')]);
    const result = await callJsonWithChain([provider], { system: 's', user: 'u', parse, wait, log: () => {} });
    expect(result.value).toBeNull();
    expect(wait).not.toHaveBeenCalled();
  });
});
