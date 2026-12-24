import { expect, it } from 'vitest'
import { createMonitor, type Trace } from './usage.ts'
import { openAI } from './openai.ts'

const env = {
  AI_ASSISTANT_ENABLED: 'true',
  OPENAI_API_KEY: 'synthetic-key',
  OPENAI_MODEL: 'synthetic-tutor-v1',
  AI_PRICE_MODEL: 'synthetic-tutor-v1',
  AI_PRICE_DATE: '2026-01-01',
  AI_INPUT_CENTS_PER_MILLION: '100',
  AI_OUTPUT_CENTS_PER_MILLION: '300',
  AI_ERROR_PERCENT: '50',
  AI_P95_MS: '100',
}
const usage = { input_tokens: 100, output_tokens: 50, total_tokens: 150 }
const row = { dispatches: 1, course: 'PYTHON', topic: '12', usage }
const discard = () => {}

it('uses separate rates and known subtotals, nearest ranks and inclusive alert thresholds', () => {
  const events: string[] = []
  const monitor = createMonitor(env, (line) => events.push(line))
  expect(monitor.snapshot()).toMatchObject({ error_rate: null, estimated_cost: null, alerts: [] })
  monitor.record({ ...row, message: 'private' } as Trace, 'id', 200, null, 99)
  expect(monitor.snapshot()).toMatchObject({ alerts: [], estimated_cost: 0.00025 })
  monitor.record({ dispatches: 2 }, 'id', 504, 'assistant_timeout', 100)
  expect(monitor.snapshot()).toMatchObject({
    total: 2,
    successful: 1,
    failed: 1,
    error_rate: 0.5,
    dispatches: 3,
    average_ms: 99.5,
    p50_ms: 99,
    p95_ms: 100,
    known_usage: 1,
    unknown_usage: 1,
    input_tokens: 100,
    output_tokens: 50,
    estimated_cost: 0.00025,
    courses: [{ id: 'PYTHON', requests: 1 }],
    topics: [{ id: '12', requests: 1 }],
    alerts: ['error_rate', 'latency'],
  })
  expect(events.join('')).not.toContain('private')
  expect(JSON.parse(events[1])).toMatchObject({
    severity: 'error',
    alerts: ['error_rate', 'latency'],
    estimated_cost: null,
  })
  console.log('Synthetic breach', events[1])
  monitor.record({ dispatches: 0 }, 'id', 200, null, 0)
  expect(monitor.snapshot()).toMatchObject({ alerts: ['latency'], not_dispatched: 1 })
})

it.each([
  null,
  {},
  { input_tokens: 2 },
  { ...usage, total_tokens: 149 },
  ...[-1, NaN, Infinity, 0.1, 1e10].map((input_tokens) => ({
    input_tokens,
    output_tokens: 0,
    total_tokens: input_tokens,
  })),
])('treats missing or invalid usage as unknown %j', (data) => {
  const monitor = createMonitor(env, discard)
  monitor.record({ dispatches: 1, usage: data } as Trace, 'id', 200, null, 5)
  expect(monitor.snapshot()).toMatchObject({
    unknown_usage: 1,
    input_tokens: null,
    output_tokens: null,
    estimated_cost: null,
  })
})

it.each([
  { OPENAI_MODEL: 'private' },
  { AI_PRICE_MODEL: 'gpt-4.1' },
  { AI_PRICE_DATE: '2026-02-31' },
  ...['', '-1', 'Infinity', '1.2', '4001'].map((AI_INPUT_CENTS_PER_MILLION) => ({
    AI_INPUT_CENTS_PER_MILLION,
  })),
])('never prices invalid or mismatched configuration %j', (override) => {
  const monitor = createMonitor({ ...env, ...override }, discard)
  monitor.record(row, 'id', 200, null, 1)
  expect(monitor.snapshot()).toMatchObject({ estimated_cost: null, known_usage: 1, priced_requests: 0 })
  expect(JSON.stringify(monitor.snapshot())).not.toContain('private')
})

it('evicts old completions and isolates a broken writer', () => {
  const monitor = createMonitor(env, () => {
    throw Error('private')
  })
  monitor.record(row, 'id', 500, 'assistant_failed', 100)
  for (let i = 0; i < 1000; i++) monitor.record({ dispatches: 0 }, 'id', 200, null, 5)
  expect(monitor.snapshot()).toMatchObject({
    total: 1000,
    failed: 0,
    topics: [],
    alerts: [],
    estimated_cost: null,
  })
})

it('counts throttle retries and preserves reported usage even for malformed output', async () => {
  let count = 0
  const provider = openAI(env, async () =>
    ++count === 1
      ? new Response(null, { status: 429, headers: { 'Retry-After': '0' } })
      : Response.json({ status: 'completed', output: [], usage: { ...usage, secret: 'private' } }),
  )
  if (typeof provider === 'string') throw Error(provider)
  const trace: Trace = { dispatches: 0 }
  const result = await provider.generate({ message: 'private', instructions: 'private' }, trace)
  expect(result.kind).toBe('assistant_invalid_response')
  expect(trace).toEqual({ dispatches: 2, usage })
})

it('clears a single slow outlier at twenty samples and retains explicit zero usage', () => {
  const monitor = createMonitor(env, discard)
  const zero = { dispatches: 1, usage: { input_tokens: 0, output_tokens: 0, total_tokens: 0 } }
  monitor.record(zero, 'id', 200, null, 100)
  for (let i = 0; i < 18; i++) monitor.record(zero, 'id', 200, null, 1)
  expect(monitor.snapshot()).toMatchObject({ p95_ms: 100, alerts: ['latency'] })
  monitor.record(zero, 'id', 200, null, 1)
  expect(monitor.snapshot()).toMatchObject({ p95_ms: 1, alerts: [], estimated_cost: 0, known_usage: 20 })
})
