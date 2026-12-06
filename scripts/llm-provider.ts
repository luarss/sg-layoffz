import { ChainProvider, ChainSpec, ChatClient, JsonCallResult, buildChain, callJson, resolveProvider } from 'tollfree';

export { rateLimitWaitMs } from 'tollfree';
export type { ChatClient } from 'tollfree';

export const DEFAULT_OPENROUTER_MODEL = 'google/gemma-4-31b-it:free';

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

const MAX_TOKENS = 4096;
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

function chainSpecs(): ChainSpec[] {
  const specs: ChainSpec[] = [{ name: 'deepseek', model: process.env.DEEPSEEK_MODEL || 'deepseek-v4-flash', ...requestLimits() }];
  if (process.env.MIMO_BASE_URL) {
    specs.push({ name: 'mimo', keyEnv: 'MIMO_API_KEY', model: process.env.MIMO_MODEL || 'mimo-v2.5', ...requestLimits() });
  }
  specs.push({
    name: 'openrouter',
    model: process.env.OPENROUTER_MODEL || DEFAULT_OPENROUTER_MODEL,
    headers: OPENROUTER_HEADERS,
    ...requestLimits(),
  });
  return specs;
}

export function getProviderChain(): ProviderConfig[] {
  const forced = process.env.LLM_PROVIDER;
  const specs = chainSpecs().filter((spec) => !forced || spec.name === forced);
  const chain = buildChain(specs);
  if (chain.length === 0) {
    throw new Error(
      'No LLM provider configured. Set at least one of:\n' +
      '  DEEPSEEK_API_KEY\n' +
      '  MIMO_API_KEY + MIMO_BASE_URL\n' +
      '  OPENROUTER_API_KEY'
    );
  }
  return chain;
}

export function injectedProvider(name: string, client: ChatClient, model: string): ChatProvider {
  return resolveProvider({ name, model, client, baseUrl: INJECTED_BASE_URL, apiKey: 'injected' }, {});
}

export function describeChain(chain: ChatProvider[]): string {
  return chain.map((provider) => `${provider.name}(${provider.model})`).join(' → ');
}

export async function callJsonWithChain<T>(
  chain: ChatProvider[],
  options: JsonCallOptions<T>
): Promise<JsonCallResult<T>> {
  return callJson(chain, { ...options, params: { max_tokens: MAX_TOKENS } });
}
