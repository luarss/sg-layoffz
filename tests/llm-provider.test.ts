import { afterEach, describe, expect, it, vi } from 'vitest';
import {
  ChatClient,
  DEFAULT_OPENROUTER_MODEL,
  NVIDIA_MODELS,
  OPENROUTER_FALLBACK_MODELS,
  ZAI_FREE_MODELS,
  callJsonWithChain,
  describeChain,
  getProviderChain,
  injectedProvider,
} from '../scripts/llm-provider';

describe('getProviderChain', () => {
  afterEach(() => {
    vi.unstubAllEnvs();
  });

  const KEY_ENVS = ['DEEPSEEK_API_KEY', 'MIMO_API_KEY', 'XIAOMI_API_KEY', 'ZAI_API_KEY', 'NVIDIA_API_KEY', 'OPENROUTER_API_KEY'];

  function clearEnv() {
    for (const name of [...KEY_ENVS, 'LLM_PROVIDER', 'MIMO_BASE_URL', 'OPENROUTER_MODEL', 'DEEPSEEK_MODEL', 'MIMO_MODEL']) {
      vi.stubEnv(name, '');
    }
  }

  function stubAllKeys() {
    clearEnv();
    vi.stubEnv('DEEPSEEK_API_KEY', 'd');
    vi.stubEnv('MIMO_API_KEY', 'm');
    vi.stubEnv('ZAI_API_KEY', 'z');
    vi.stubEnv('NVIDIA_API_KEY', 'n');
    vi.stubEnv('OPENROUTER_API_KEY', 'o');
  }

  function onlyOpenRouter() {
    clearEnv();
    vi.stubEnv('LLM_PROVIDER', 'openrouter');
    vi.stubEnv('OPENROUTER_API_KEY', 'test-key');
  }

  it('defaults OpenRouter to a served free model, not the retired owl-alpha slug', () => {
    onlyOpenRouter();
    const [openrouter] = getProviderChain();
    expect(openrouter.model).toBe(DEFAULT_OPENROUTER_MODEL);
    expect(openrouter.models).not.toContain('openrouter/owl-alpha');
    expect(openrouter.models.every((model) => model.endsWith(':free'))).toBe(true);
  });

  it('rotates OpenRouter through several free models', () => {
    onlyOpenRouter();
    expect(getProviderChain()[0].models).toEqual(OPENROUTER_FALLBACK_MODELS);
    expect(OPENROUTER_FALLBACK_MODELS.length).toBeGreaterThan(1);
  });

  it('tries an OPENROUTER_MODEL override first, then the fallbacks', () => {
    onlyOpenRouter();
    vi.stubEnv('OPENROUTER_MODEL', 'some/other-model');
    expect(getProviderChain()[0].models).toEqual(['some/other-model', ...OPENROUTER_FALLBACK_MODELS]);
  });

  it('does not repeat an override that is already a fallback', () => {
    onlyOpenRouter();
    vi.stubEnv('OPENROUTER_MODEL', DEFAULT_OPENROUTER_MODEL);
    expect(getProviderChain()[0].models).toEqual(OPENROUTER_FALLBACK_MODELS);
  });

  it('orders DeepSeek → MiMo → Z.ai → NVIDIA → OpenRouter', () => {
    stubAllKeys();
    expect(getProviderChain().map((provider) => provider.name)).toEqual(['deepseek', 'mimo', 'zai', 'nvidia', 'openrouter']);
  });

  it('pins Z.ai and NVIDIA to models their APIs still serve, not the stale tollfree defaults', () => {
    stubAllKeys();
    const chain = getProviderChain();
    const zai = chain.find((provider) => provider.name === 'zai');
    const nvidia = chain.find((provider) => provider.name === 'nvidia');
    expect(zai?.models).toEqual(ZAI_FREE_MODELS);
    expect(zai?.models).not.toContain('glm-4-flash');
    expect(nvidia?.models).toEqual(NVIDIA_MODELS);
    expect(nvidia?.models).not.toContain('nvidia/nemotron-3-super-120b-a12b');
  });

  it('describes every model in the chain', () => {
    stubAllKeys();
    expect(describeChain(getProviderChain())).toContain(
      `openrouter(${OPENROUTER_FALLBACK_MODELS.join(' | ')})`
    );
  });

  it('includes MiMo without a base URL override and accepts the XIAOMI_API_KEY alias', () => {
    clearEnv();
    vi.stubEnv('XIAOMI_API_KEY', 'x');
    const [mimo] = getProviderChain();
    expect(mimo.name).toBe('mimo');
    expect(mimo.apiKey).toBe('x');
    expect(mimo.baseUrl).toBe('https://api.xiaomimimo.com/v1');
  });

  it('honours a MIMO_BASE_URL override', () => {
    stubAllKeys();
    vi.stubEnv('MIMO_BASE_URL', 'https://mimo.example/v1');
    expect(getProviderChain()[1].baseUrl).toBe('https://mimo.example/v1');
  });

  it('skips providers without a key', () => {
    clearEnv();
    vi.stubEnv('ZAI_API_KEY', 'z');
    vi.stubEnv('OPENROUTER_API_KEY', 'o');
    expect(getProviderChain().map((provider) => provider.name)).toEqual(['zai', 'openrouter']);
  });

  it('applies request limits and OpenRouter attribution headers', () => {
    stubAllKeys();
    const chain = getProviderChain();
    expect(chain.every((provider) => provider.timeoutMs === 120_000 && provider.maxRetries === 1)).toBe(true);
    expect(chain[chain.length - 1].headers['X-Title']).toBe('sg-layoffz');
  });

  it('throws when no provider has a key', () => {
    clearEnv();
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
        max_tokens: 8192,
        response_format: { type: 'json_object' },
      })
    );
  });
});
