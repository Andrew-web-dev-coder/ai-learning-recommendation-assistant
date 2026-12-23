import test from 'node:test'
import assert from 'node:assert/strict'
import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { PassThrough } from 'node:stream'
import { setImmediate as tick } from 'node:timers/promises'
import { approval, consume, policy, units, perCall } from './budget.mjs'
import { transport, peak, summary, settings } from './owner-transport.mjs'
import { batch, questions } from './questions.mjs'
import { reviewer, display, score, dimensions, source, checkDeadline } from './review.mjs'
import { openAI } from '../../server/openai.ts'

const endpoint = 'https://api.openai.com/v1/responses'
const options = (id, change = {}) => ({
  signal: new AbortController().signal,
  method: 'POST',
  redirect: 'error',
  body: JSON.stringify({
    model: policy.model,
    store: false,
    max_output_tokens: 512,
    instructions: 'synthetic tutor',
    input: JSON.stringify({
      message: questions[id],
      progress: { recentResults: id === 'L09' ? [] : [false] },
      history: [],
    }),
    ...change,
  }),
})
function reply(body) {
  const input_tokens = units(body)
  return {
    status: 'completed',
    output: [
      {
        type: 'message',
        role: 'assistant',
        status: 'completed',
        content: [{ type: 'output_text', text: 'Example' }],
      },
    ],
    usage: { input_tokens, output_tokens: 7, total_tokens: input_tokens + 7 },
  }
}
test('exact synthetic tariff and framing, complete envelope and one immutable reservation', (t) => {
  const dir = mkdtempSync(join(tmpdir(), 'ledger-'))
  t.after(() => rmSync(dir, { recursive: true, force: true }))
  const permit = approval('1'.repeat(32))
  for (const field of Object.keys(policy)) assert.throws(() => consume(dir, { ...permit, [field]: null }))
  consume(dir, permit)
  assert.throws(() => consume(dir, permit))
  assert.equal(perCall * 11, policy.maxCost)
  assert.equal(11 * (policy.inputLimit + policy.outputLimit), 50688)
})
for (const [name, mutate] of Object.entries({
  model: (o) => options('D01', { model: 'unapproved-model' }),
  envelope: () => options('D01', { extra: 'ž'.repeat(2048) }),
  history: () =>
    options('D09', {
      input: JSON.stringify({
        message: questions.D09,
        history: [{ user: questions.D01, assistant: '"'.repeat(3000) }],
      }),
    }),
  redirect: (o) => ({ ...o, redirect: 'follow' }),
  method: (o) => ({ ...o, method: 'GET' }),
  earlyFollow: () => options('D09'),
})) {
  test(name + ' rejected before dispatch', async () => {
    const g = transport(() => assert.fail())
    await assert.rejects(g.send(endpoint, mutate(options('D01'))))
    assert.equal(g.intervals.length, 0)
  })
}
test('no external destination or retry after 429', async () => {
  let sent = 0
  const fake = async () => {
    sent++
    return new Response(null, { status: 429, headers: { 'Retry-After': '0' } })
  }
  await assert.rejects(transport(fake).send('https://example.invalid', options('D01')))
  assert.equal(sent, 0)
  const guard = transport(fake)
  const adapter = openAI(settings, guard.send)
  await adapter.generate({
    message: JSON.stringify({ message: questions.D01 }),
    instructions: 'test',
    signal: new AbortController().signal,
  })
  await assert.rejects(guard.send(endpoint, options('D02')))
  assert.equal(sent, 1)
})
for (const [name, change] of Object.entries({
  malformed: () => ({}),
  missing: (x) => ({ ...x, usage: null }),
  inconsistent: (x) => ({ ...x, usage: { ...x.usage, total_tokens: 1 } }),
  zero: (x) => ({ ...x, usage: { input_tokens: 0, output_tokens: 0, total_tokens: 0 } }),
  excessInput: (x) => ({ ...x, usage: { input_tokens: 4097, output_tokens: 7, total_tokens: 4104 } }),
  excessOutput: (x) => ({
    ...x,
    usage: { ...x.usage, output_tokens: 513, total_tokens: x.usage.input_tokens + 513 },
  }),
  implausible: (x) => ({ ...x, usage: { input_tokens: 1, output_tokens: 1, total_tokens: 2 } }),
  unsafe: (x) => ({ ...x, output: [] }),
})) {
  test(name + ' HTTP 200 stops later admission and cancels outstanding body', async () => {
    let cancelled = false
    const g = transport(async (body) =>
      body.includes(questions.D03)
        ? new Response(
            new ReadableStream({
              cancel() {
                cancelled = true
              },
            }),
          )
        : Response.json(change(reply(body))),
    )
    const pending = assert.rejects(g.send(endpoint, options('D03')))
    await assert.rejects(g.send(endpoint, options('D01')))
    await pending
    await assert.rejects(g.send(endpoint, options('D02')))
    assert.equal(cancelled, true)
    assert.deepEqual(summary(g.intervals), {
      active: 0,
      peak: 2,
      dispatched: 2,
      unknown: 2,
      reservedCost: 2 * perCall,
      reservedTokens: 9216,
    })
  })
}
test('ten overlapping delayed bodies, independently verified against ten serial completions', async () => {
  const releases = []
  const g = transport(
    async (body) =>
      new Response(
        new ReadableStream({
          start(controller) {
            releases.push(() => {
              controller.enqueue(Buffer.from(JSON.stringify(reply(body))))
              controller.close()
            })
          },
        }),
      ),
  )
  const pending = batch.map((key) => g.send(endpoint, options(key)))
  await tick()
  assert.equal(summary(g.intervals).active, 10)
  for (const release of releases) release()
  await Promise.all(pending)
  assert.equal(peak(g.intervals), 10)
  const serial = transport(async (body) => Response.json(reply(body)))
  for (const id of batch) await serial.send(endpoint, options(id))
  assert.equal(peak(serial.intervals), 1)
  assert.equal(
    peak([
      { start: 1, end: 2 },
      { start: 2, end: 3 },
    ]),
    1,
  )
})
test('mandatory applicability, controlled justifications and disjoint sources', () => {
  for (const [key, required] of Object.entries(dimensions)) {
    const marks = Array.from('123456789', (digit) => (required.includes(digit) ? '2' : '-')).join('')
    assert.throws(() => score(key, '2--------', {}, 'delivered-model'))
    for (const kind of ['mock', 'fallback', 'deterministic']) assert.throws(() => score(key, marks, {}, kind))
    assert.equal(score(key, marks, {}, 'delivered-model').stop, false)
    for (const mark of ['0', '1']) {
      const partial = mark + marks.slice(1)
      assert.throws(() => score(key, partial, {}, 'delivered-model'))
      assert.throws(() => score(key, partial, { 1: 'raw comment' }, 'delivered-model'))
      assert.equal(score(key, partial, { 1: 'incorrect' }, 'delivered-model').stop, mark === '0')
    }
  }
  assert.equal(display('\x1b[31mif flag:\n    act()\nį mokyklą\u200b'), 'if flag:\n    act()\nį mokyklą ')
  assert.equal(source('next', 'Example'), 'deterministic')
  assert.equal(
    source('hint', 'Try explaining your reasoning one step at a time. Which step is unclear?'),
    'fallback',
  )
  assert.throws(() => checkDeadline(0, 600001))
})
test('terminal Ctrl+C resolves pending review through cancellation', async () => {
  const input = new PassThrough()
  input.isTTY = true
  const cli = reviewer(new AbortController(), input, new PassThrough())
  try {
    const pending = cli.ask('score', 5000)
    input.write('\x03')
    await assert.rejects(pending, { name: 'AbortError' })
  } finally {
    cli.close()
  }
})

test('new admission waits for body validation and stops on malformed JSON', async () => {
  let finish
  const g = transport(
    async () =>
      new Response(
        new ReadableStream({
          start(c) {
            finish = () => {
              c.enqueue(Buffer.from('{'))
              c.close()
            }
          },
        }),
      ),
  )
  const one = assert.rejects(g.send(endpoint, options('D01')))
  await tick()
  const two = assert.rejects(g.send(endpoint, options('D02')))
  await tick()
  assert.equal(g.intervals.length, 1)
  finish()
  await Promise.all([one, two])
  assert.equal(g.intervals.length, 1)
})

test('legacy byte boundary retained as a secondary limit, independently of framing', async () => {
  for (const n of [3584, 3585]) {
    const { input } = JSON.parse(options('D01').body)
    const request = options('D01', { instructions: 'x'.repeat(n - Buffer.byteLength(input)) })
    const g = transport(async (body) => Response.json(reply(body)))
    if (n === 3584) assert.equal((await g.send(endpoint, request)).status, 200)
    else await assert.rejects(g.send(endpoint, request))
    assert.equal(g.intervals.length, n === 3584 ? 1 : 0)
  }
})
test('aborted fetch retains full exposure and stops the next question', async () => {
  const controller = new AbortController()
  const g = transport(async () => new Promise(() => {}))
  const pending = assert.rejects(g.send(endpoint, { ...options('D01'), signal: controller.signal }))
  controller.abort()
  await pending
  await assert.rejects(g.send(endpoint, options('D02')))
  assert.equal(g.intervals.length, 1)
  assert.equal(summary(g.intervals).reservedCost, perCall)
})
