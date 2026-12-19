import { expect, it, vi } from 'vitest';
import { createAssistant } from './assistant-service.ts';
import { openAI } from './openai.ts';

const env = { AI_ASSISTANT_ENABLED: 'true', OPENAI_API_KEY: 'fixture-key', OPENAI_MODEL: 'fixture-model' };
const body = { message: 'private question' };
const usage = { input_tokens: 4, output_tokens: 6, total_tokens: 10 };
const message = (text: string) => ({
  type: 'message', role: 'assistant', status: 'completed', content: [{ type: 'output_text', text }],
});
const completed = {
  status: 'completed', output: [{ type: 'reasoning' }, message('Learn '), message('Python')],
  usage: { ...usage, private: 'hidden' },
};

it('sends a bounded, stateless request and selects only assistant text and counts', async () => {
  const request = vi.fn<typeof fetch>().mockResolvedValue(Response.json(completed));
  const assistant = createAssistant(openAI(env, request));
  expect(await assistant(body)).toEqual({ kind: 'ok', response: { text: 'Learn Python', usage } });
  const [url, options] = request.mock.calls[0];
  expect(url).toBe('https://api.openai.com/v1/responses');
  expect(options).toMatchObject({ method: 'POST', redirect: 'error', headers: { Authorization: 'Bearer fixture-key' } });
  expect(JSON.parse(String(options?.body))).toEqual({
    model: env.OPENAI_MODEL, input: body.message, max_output_tokens: 512, store: false,
  });
});

it('drops untrusted usage values', async () => {
  const assistant = createAssistant(openAI(env, async () => Response.json({
    ...completed, usage: { ...usage, total_tokens: 'private' },
  })));
  expect(await assistant(body)).toMatchObject({ kind: 'ok', response: { usage: null } });
});

it('fails closed without configuration', async () => {
  expect(openAI({})).toBe('assistant_disabled');
  for (const override of [{ OPENAI_API_KEY: '' }, { OPENAI_MODEL: '' },
    { AI_REQUEST_TIMEOUT_MS: '0' }, { AI_MAX_OUTPUT_TOKENS: '2049' }]) {
    expect(openAI({ ...env, ...override })).toBe('assistant_unconfigured');
  }
});

it('rejects invalid input before calling the provider', async () => {
  const generate = vi.fn();
  const assistant = createAssistant({ generate });
  for (const value of [null, {}, { message: 4 }, { message: ' ' }, { message: 'x'.repeat(2001) }, { ...body, model: 'x' }]) {
    expect(await assistant(value)).toEqual({ kind: 'invalid_message' });
  }
  expect(generate).not.toHaveBeenCalled();
});

it.each([[401, 'assistant_auth_failed'], [429, 'assistant_busy'], [500, 'assistant_failed']] as const)(
  'sanitizes HTTP %i', async (status, kind) => {
    const assistant = createAssistant(openAI(env, async () => new Response('fixture-key', { status })));
    expect(await assistant(body)).toEqual({ kind });
  });

it('rejects partial, malformed and empty results', async () => {
  for (const data of ['{', 'null', '{}', JSON.stringify({ ...completed, output: [message(' ')] }),
    JSON.stringify({ ...completed, output: [message('exposed fixture-key')] }),
    JSON.stringify({ ...completed, output: [null] })]) {
    expect(await createAssistant(openAI(env, async () => new Response(data)))(body))
      .toEqual({ kind: 'assistant_invalid_response' });
  }
  const assistant = createAssistant(openAI(env, async () => Response.json({ ...completed, status: 'incomplete' })));
  expect(await assistant(body)).toEqual({ kind: 'assistant_incomplete' });
});

it('aborts stalled requests', async () => {
  const assistant = createAssistant(openAI({ ...env, AI_REQUEST_TIMEOUT_MS: '1000' },
    async (_, options) => new Promise((_, reject) => {
      options?.signal?.addEventListener('abort', () => reject(new Error('private')));
    })));
  expect(await assistant(body)).toEqual({ kind: 'assistant_timeout' });
});
