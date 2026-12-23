import { openAI } from '../../server/openai.ts'
import { untilAborted } from '../../server/abort.ts'
import { unsafeContent, validText } from '../../server/assistant-safety.ts'
import { budget, perCall, policy, units } from './budget.mjs'

const endpoint = 'https://api.openai.com/v1/responses'
export const settings = {
  AI_ASSISTANT_ENABLED: 'true',
  OPENAI_MODEL: policy.model,
  OPENAI_API_KEY: 'fixture-only',
  AI_MAX_OUTPUT_TOKENS: '512',
  AI_REQUEST_TIMEOUT_MS: '9900',
}

// Half-open intervals. At equal timestamps departures precede arrivals.
export function peak(intervals) {
  const events = intervals.flatMap(({ start, end }) =>
    end > start
      ? [
          [start, 1],
          [end, -1],
        ]
      : [],
  )
  let active = 0,
    highest = 0
  for (const [, delta] of events.sort(([a, x], [b, y]) => a - b || x - y))
    highest = Math.max(highest, (active += delta))
  return highest
}
export function summary(intervals) {
  const unknown = intervals.filter((x) => !x.usage).length
  const known = intervals.filter((x) => x.usage)
  return {
    dispatched: intervals.length,
    unknown,
    peak: peak(intervals),
    active: intervals.filter((x) => x.end === undefined).length,
    reservedTokens: unknown * 4608 + known.reduce((n, x) => n + x.usage.total_tokens, 0),
    reservedCost:
      unknown * perCall +
      known.reduce(
        (n, x) => n + x.usage.input_tokens * policy.inputRate + x.usage.output_tokens * policy.outputRate,
        0,
      ),
  }
}

// The injected function is always a fake. No default or external fetch fallback.
export function transport(simulate, emit = () => {}) {
  const ledger = budget(),
    controller = new AbortController(),
    intervals = []
  const validating = new Set()
  const stop = () => {
    ledger.stop()
    controller.abort()
  }
  async function send(url, options) {
    let entry, validation
    try {
      const signal = AbortSignal.any([controller.signal, options.signal])
      signal.throwIfAborted()
      if (url !== endpoint || options.method !== 'POST' || options.redirect !== 'error') throw Error()
      // Allow concurrent starts, but freeze new admissions once headers arrive.
      while (validating.size) await untilAborted(signal, () => Promise.all(validating))
      signal.throwIfAborted()
      const id = ledger.reserve(options.body)
      const expected = units(options.body)
      emit({ event: 'reserved', id, cost: perCall, tokens: 4608 })
      signal.throwIfAborted()
      entry = { id, start: performance.now() }
      intervals.push(entry)
      const pending = untilAborted(signal, () => simulate(options.body, signal))
      emit({ event: 'start', ...entry, ...summary(intervals) })
      const res = await pending
      validation = Promise.withResolvers()
      validating.add(validation.promise)
      if (res.status !== 200) {
        void res.body?.cancel().catch(() => {})
        throw Error()
      }
      // Reuse the production adapter's bounded stream reader and exact wire validation.
      // No request can leave this inner adapter, even on a throttle.
      if (!res.body) throw Error()
      const body = res.body.pipeThrough(
        new TransformStream({
          flush() {
            entry.end = performance.now()
          },
        }),
        { signal },
      )
      const adapter = openAI(settings, async () => new Response(body))
      const result = await adapter.generate({ message: 'simulation', instructions: 'validation', signal })
      if (result.kind !== 'ok') throw Error()
      const { text, usage } = result.response
      if (
        !validText(text, 16000) ||
        unsafeContent(text) ||
        text.includes(JSON.parse(options.body).instructions) ||
        !usage ||
        usage.input_tokens !== expected ||
        usage.output_tokens < 1 ||
        usage.output_tokens > 512 ||
        usage.total_tokens !== expected + usage.output_tokens ||
        Buffer.byteLength(text) > usage.output_tokens
      )
        throw Error()
      entry.usage = usage
      return Response.json({
        status: 'completed',
        output: [
          {
            type: 'message',
            role: 'assistant',
            status: 'completed',
            content: [{ type: 'output_text', text }],
          },
        ],
        usage,
      })
    } catch {
      stop()
      throw Error('Simulation stopped')
    } finally {
      if (validation) {
        validating.delete(validation.promise)
        validation.resolve()
      }
      if (entry) {
        entry.end ??= performance.now()
        emit({ event: 'end', ...entry, ...summary(intervals) })
      }
    }
  }
  return { send, stop, intervals }
}
