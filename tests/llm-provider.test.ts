import { afterEach, describe, expect, it, vi } from 'vitest';
import { DEFAULT_OPENROUTER_MODEL, getProviderChain } from '../scripts/llm-provider';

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
