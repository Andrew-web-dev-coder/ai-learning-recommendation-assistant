import type { Trace } from './usage.ts';
import { setTimeout as delay } from 'node:timers/promises';
import { untilAborted } from './abort.ts';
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
    if (item.type === 'reasoning') continue;
    if (item.type !== 'message' || !Array.isArray(item.content) || !item.content.length) return invalid;
    if (item.role !== 'assistant' || item.status !== 'completed') return invalid;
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

function retryDelay(header: string | null) {
  if (!header) return;
  if (/^\d+$/.test(header)) return Number(header) * 1000;
  // Accept IMF-fixdate only, not the loose numeric dates accepted by Date.parse.
  if (!/^[A-Z][a-z]{2}, \d{2} [A-Z][a-z]{2} \d{4} \d\d:\d\d:\d\d GMT$/.test(header)) return;
  const time = Date.parse(header);
  // Date.parse can normalize invalid calendar dates and ignore a wrong weekday.
  if (Number.isFinite(time) && new Date(time).toUTCString() === header) {
    return Math.max(0, time - Date.now());
  }
}

async function readOutput(res: Response, key: string, signal: AbortSignal, trace?: Trace): Promise<AssistantOutcome> {
  const invalid = { kind: 'assistant_invalid_response' } as const;
  if (!res.body) return invalid;
  const reader = res.body.getReader();
  const cancel = () => { void reader.cancel().catch(() => {}); };
  signal.addEventListener('abort', cancel, { once: true });
  try {
    const bytes = Buffer.alloc(128 * 1024);
    let offset = 0;
    while (true) {
      signal.throwIfAborted();
      const { value, done } = await reader.read();
      if (done) break;
      if (offset + value.length > bytes.length) {
        cancel();
        return invalid;
      }
      bytes.set(value, offset);
      offset += value.length;
    }
    try {
      const data = JSON.parse(new TextDecoder('utf-8', { fatal: true }).decode(bytes.subarray(0, offset)));
      if (trace && record(data)) trace.usage = usage(data.usage);
      return parse(data, key);
    } catch {
      return invalid;
    }
  } finally {
    signal.removeEventListener('abort', cancel);
  }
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
    async generate({ message, instructions, signal: parent }, trace) {
      const timer = new AbortController();
      const deadline = performance.now() + timeout;
      const alarm = setTimeout(() => timer.abort(), timeout);
      const signal = parent ? AbortSignal.any([parent, timer.signal]) : timer.signal;
      try {
        return await untilAborted(signal, async (): Promise<AssistantOutcome> => {
          for (let attempt = 0; ; attempt++) {
            signal.throwIfAborted();
            if (performance.now() >= deadline) return { kind: 'assistant_timeout' };
            if (trace) trace.dispatches++;
            const res = await request('https://api.openai.com/v1/responses', {
              method: 'POST', signal, redirect: 'error',
              headers: { Authorization: 'Bearer ' + key, 'Content-Type': 'application/json' },
              // Responses treats a string input as a user message. Never promote it to instructions.
              body: JSON.stringify({ model, instructions, input: message, max_output_tokens: maxTokens, store: false }),
            });
            if (res.ok && !signal.aborted) return readOutput(res, key, signal, trace);
            void res.body?.cancel().catch(() => {});
            signal.throwIfAborted();
            if (res.status === 401 || res.status === 403) return { kind: 'assistant_auth_failed' };
            // Only explicit throttling is safe to replay. Share one slot and deadline.
            if (res.status !== 429) return { kind: 'assistant_failed' };
            const wait = retryDelay(res.headers.get('Retry-After'));
            if (attempt === 0 && wait !== undefined && wait <= 2000 && performance.now() + wait < deadline) {
              await delay(wait, undefined, { signal });
              continue;
            }
            if (wait !== undefined && Number.isSafeInteger(wait)) {
              return { kind: 'assistant_busy', retryAfter: Math.max(1, Math.ceil(wait / 1000)) };
            }
            return { kind: 'assistant_busy' };
          }
        });
      } catch {
        return { kind: timer.signal.aborted ? 'assistant_timeout' : 'assistant_failed' };
      } finally {
        clearTimeout(alarm);
      }
    },
  };
}
