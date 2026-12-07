import { ChainProvider, ChainSpec, ChatClient, JsonCallResult, buildChain, callJson, resolveProvider } from 'tollfree';

export { rateLimitWaitMs } from 'tollfree';
export type { ChatClient } from 'tollfree';

export const DEFAULT_OPENROUTER_MODEL = 'google/gemma-4-31b-it:free';
export const OPENROUTER_FALLBACK_MODELS = [
  DEFAULT_OPENROUTER_MODEL,
  'google/gemma-4-26b-a4b-it:free',
  'nvidia/nemotron-3-ultra-550b-a55b:free',
];
export const ZAI_FREE_MODELS = ['glm-4.7-flash', 'glm-4.5-flash'];
export const NVIDIA_MODELS = ['nvidia/nemotron-3-ultra-550b-a55b', 'nvidia/nemotron-3.5-lightning-30b-a3b'];

export type ProviderConfig = ChainProvider;
export type ChatProvider = ChainProvider;

export interface JsonCallOptions<T> {
  system: string;
  user: string;
  parse: (raw: string) => T | null;
  attempts?: number;
  rateLimitRetries?: number;
  log?: (message: string) => void;
  wait?: (ms: number) => Promise<void>;
}

const MAX_TOKENS = 8192;
const REQUEST_TIMEOUT_MS = Number(process.env.LLM_TIMEOUT_MS) || 120_000;
const REQUEST_MAX_RETRIES = Number.isFinite(Number(process.env.LLM_MAX_RETRIES))
  ? Number(process.env.LLM_MAX_RETRIES)
  : 1;
const OPENROUTER_HEADERS = {
  'HTTP-Referer': 'https://github.com/luarss/sg-layoffz',
  'X-Title': 'sg-layoffz',
};
const INJECTED_BASE_URL = 'https://injected.invalid/v1';

function requestLimits(): Pick<ChainSpec, 'timeoutMs' | 'maxRetries'> {
  return { timeoutMs: REQUEST_TIMEOUT_MS, maxRetries: REQUEST_MAX_RETRIES };
}

function openrouterModels(): string[] {
  const override = process.env.OPENROUTER_MODEL;
  const models = override ? [override, ...OPENROUTER_FALLBACK_MODELS] : OPENROUTER_FALLBACK_MODELS;
  return [...new Set(models)];
}

function chainSpecs(): ChainSpec[] {
  return [
    { name: 'deepseek', model: process.env.DEEPSEEK_MODEL || 'deepseek-v4-flash', ...requestLimits() },
    { name: 'mimo', model: process.env.MIMO_MODEL || 'mimo-v2.6-flash', ...requestLimits() },
    { name: 'zai', models: ZAI_FREE_MODELS, ...requestLimits() },
    { name: 'nvidia', models: NVIDIA_MODELS, ...requestLimits() },
    { name: 'openrouter', models: openrouterModels(), headers: OPENROUTER_HEADERS, ...requestLimits() },
  ];
}

export function getProviderChain(): ProviderConfig[] {
  const forced = process.env.LLM_PROVIDER;
  const specs = chainSpecs().filter((spec) => !forced || spec.name === forced);
  const chain = buildChain(specs);
  if (chain.length === 0) {
    throw new Error(
      'No LLM provider configured. Set at least one of:\n' +
      '  DEEPSEEK_API_KEY\n' +
      '  MIMO_API_KEY (or XIAOMI_API_KEY)\n' +
      '  ZAI_API_KEY\n' +
      '  NVIDIA_API_KEY\n' +
      '  OPENROUTER_API_KEY'
    );
  }
  return chain;
}

export function injectedProvider(name: string, client: ChatClient, model: string): ChatProvider {
  return resolveProvider({ name, model, client, baseUrl: INJECTED_BASE_URL, apiKey: 'injected' }, {});
}

export function describeChain(chain: ChatProvider[]): string {
  return chain.map((provider) => `${provider.name}(${provider.models.join(' | ')})`).join(' → ');
}

export async function callJsonWithChain<T>(
  chain: ChatProvider[],
  options: JsonCallOptions<T>
): Promise<JsonCallResult<T>> {
  return callJson(chain, { ...options, params: { max_tokens: MAX_TOKENS } });
}
