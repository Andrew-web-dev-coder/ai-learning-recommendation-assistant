import type { AssistantOutcome, AssistantResponse, LlmProvider } from './assistant-service.ts';

function record(value: unknown): value is Record<string, unknown> {
  return !!value && typeof value === 'object' && !Array.isArray(value);
}

function count(value: unknown): value is number {
  return typeof value === 'number' && Number.isSafeInteger(value) && value >= 0;
}

function usage(value: unknown): AssistantResponse['usage'] {
  if (!record(value)) return null;
  const { input_tokens, output_tokens, total_tokens } = value;
  if (!count(input_tokens) || !count(output_tokens) || !count(total_tokens) ||
      input_tokens + output_tokens !== total_tokens) return null;
  return { input_tokens, output_tokens, total_tokens };
}

function parse(data: unknown, key: string): AssistantOutcome {
  const invalid = { kind: 'assistant_invalid_response' } as const;
  if (!record(data)) return invalid;
  if (data.status === 'incomplete') return { kind: 'assistant_incomplete' };
  if (data.status !== 'completed' || data.error || !Array.isArray(data.output)) return invalid;
  const parts: string[] = [];
  for (const item of data.output) {
    if (!record(item) || typeof item.type !== 'string') return invalid;
    if (item.type !== 'message') continue;
    if (item.role !== 'assistant' || item.status !== 'completed' || !Array.isArray(item.content)) return invalid;
    for (const part of item.content) {
      if (!record(part) || part.type !== 'output_text' || typeof part.text !== 'string') return invalid;
      parts.push(part.text);
    }
  }
  const text = parts.join('').trim();
  return text && !text.includes(key) ? { kind: 'ok', response: { text, usage: usage(data.usage) } } : invalid;
}

function bounded(raw: string | undefined, fallback: number, min: number, max: number) {
  if (raw === undefined) return fallback;
  const n = Number(raw);
  return /^\d+$/.test(raw) && n >= min && n <= max ? n : undefined;
}

export function openAI(env: NodeJS.ProcessEnv, request = fetch):
    LlmProvider | 'assistant_disabled' | 'assistant_unconfigured' {
  if (env.AI_ASSISTANT_ENABLED !== 'true') return 'assistant_disabled';
  const key = env.OPENAI_API_KEY;
  const model = env.OPENAI_MODEL;
  const timeout = bounded(env.AI_REQUEST_TIMEOUT_MS, 20000, 1000, 60000);
  const maxTokens = bounded(env.AI_MAX_OUTPUT_TOKENS, 512, 16, 2048);
  if (!key || !/^[!-~]{1,512}$/.test(key) || !model || !/^[\w.:-]{1,128}$/.test(model) ||
      !timeout || !maxTokens) return 'assistant_unconfigured';

  return {
    async generate({ message, instructions }) {
      const signal = AbortSignal.timeout(timeout);
      try {
        const res = await request('https://api.openai.com/v1/responses', {
          method: 'POST', signal, redirect: 'error',
          headers: { Authorization: 'Bearer ' + key, 'Content-Type': 'application/json' },
          body: JSON.stringify({ model, instructions, input: message, max_output_tokens: maxTokens, store: false }),
        });
        if (!res.ok) {
          await res.body?.cancel();
          if (res.status === 401 || res.status === 403) return { kind: 'assistant_auth_failed' };
          if (res.status === 429) return { kind: 'assistant_busy' };
          return { kind: 'assistant_failed' };
        }
        return parse(await res.json(), key);
      } catch (error) {
        if (signal.aborted) return { kind: 'assistant_timeout' };
        return { kind: error instanceof SyntaxError ? 'assistant_invalid_response' : 'assistant_failed' };
      }
    },
  };
}
