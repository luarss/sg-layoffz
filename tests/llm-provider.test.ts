import { afterEach, describe, expect, it, vi } from 'vitest';
import {
  ChatClient,
  DEFAULT_OPENROUTER_MODEL,
  callJsonWithChain,
  describeChain,
  getProviderChain,
  injectedProvider,
} from '../scripts/llm-provider';

describe('getProviderChain', () => {
  afterEach(() => {
    vi.unstubAllEnvs();
  });

  function stubAllKeys() {
    vi.stubEnv('LLM_PROVIDER', '');
    vi.stubEnv('DEEPSEEK_API_KEY', 'd');
    vi.stubEnv('MIMO_API_KEY', 'm');
    vi.stubEnv('MIMO_BASE_URL', 'https://mimo.example/v1');
    vi.stubEnv('OPENROUTER_API_KEY', 'o');
    vi.stubEnv('OPENROUTER_MODEL', '');
    vi.stubEnv('DEEPSEEK_MODEL', '');
    vi.stubEnv('MIMO_MODEL', '');
  }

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

  it('orders DeepSeek → MiMo → OpenRouter with the expected models', () => {
    stubAllKeys();
    expect(describeChain(getProviderChain())).toBe(
      `deepseek(deepseek-v4-flash) → mimo(mimo-v2.5) → openrouter(${DEFAULT_OPENROUTER_MODEL})`
    );
  });

  it('uses the MiMo base URL and requires it to include MiMo', () => {
    stubAllKeys();
    expect(getProviderChain()[1].baseUrl).toBe('https://mimo.example/v1');
    vi.stubEnv('MIMO_BASE_URL', '');
    expect(getProviderChain().map((provider) => provider.name)).toEqual(['deepseek', 'openrouter']);
  });

  it('applies request limits and OpenRouter attribution headers', () => {
    stubAllKeys();
    const chain = getProviderChain();
    expect(chain.every((provider) => provider.timeoutMs === 120_000 && provider.maxRetries === 1)).toBe(true);
    expect(chain[2].headers['X-Title']).toBe('sg-layoffz');
  });

  it('throws when no provider has a key', () => {
    vi.stubEnv('LLM_PROVIDER', '');
    vi.stubEnv('DEEPSEEK_API_KEY', '');
    vi.stubEnv('MIMO_API_KEY', '');
    vi.stubEnv('OPENROUTER_API_KEY', '');
    expect(() => getProviderChain()).toThrow(/No LLM provider configured/);
  });
});

describe('callJsonWithChain', () => {
  it('sends JSON mode, temperature 0 and the token ceiling', async () => {
    const create = vi.fn(async () => ({ choices: [{ message: { content: '{"ok":true}' }, finish_reason: 'stop' }] }));
    const client = { chat: { completions: { create } } } as unknown as ChatClient;
    const result = await callJsonWithChain([injectedProvider('fake', client, 'fake-model')], {
      system: 's',
      user: 'u',
      parse: (raw) => JSON.parse(raw) as { ok: boolean },
      log: () => {},
    });
    expect(result.value).toEqual({ ok: true });
    expect(create).toHaveBeenCalledWith(
      expect.objectContaining({
        model: 'fake-model',
        temperature: 0,
        max_tokens: 4096,
        response_format: { type: 'json_object' },
      })
    );
  });
});
