// Preloaded only by the disposable rehearsal backend. Deny every external destination.
import { readFileSync, writeFileSync } from 'node:fs'
import { approval, authorized, record, units } from './budget.mjs'
import { settings, transport } from './owner-transport.mjs'
import { isDeepStrictEqual } from 'node:util'
const file = process.env.TRIAL_FILE
const permit = JSON.parse(readFileSync(file, 'utf8'))
if (
  !process.send ||
  !authorized(process.env) ||
  !isDeepStrictEqual(permit, { event: 'consumed', ...approval(permit.run) })
)
  throw Error('Disabled')
writeFileSync(file + '.started', 'MOCK', { flag: 'wx', mode: 0o600, flush: true })
Object.assign(process.env, settings)
const original = globalThis.fetch
const waiting = []
const guard = transport(
  async (body, signal) => {
    const index = waiting.length
    if (waiting.length < 10)
      await new Promise((resolve, reject) => {
        waiting.push(resolve)
        signal.addEventListener('abort', () => reject(Error()), { once: true })
        if (waiting.length === 10 && process.env.TRIAL_MODE !== 'stall') waiting.forEach((ready) => ready())
      })
    if (process.env.TRIAL_MODE === 'invalid') {
      if (index === 0) return Response.json({})
      await new Promise((_, reject) =>
        signal.addEventListener('abort', () => reject(Error()), { once: true }),
      )
    }
    const text = 'Example'
    const input_tokens = units(body),
      output_tokens = Buffer.byteLength(text)
    return Response.json({
      status: 'completed',
      output: [
        { type: 'message', role: 'assistant', status: 'completed', content: [{ type: 'output_text', text }] },
      ],
      usage: { input_tokens, output_tokens, total_tokens: input_tokens + output_tokens },
    })
  },
  (event) => {
    record(file, event)
    process.send(event)
  },
)
process.once('message', (message) => {
  if (message !== 'stop') return
  guard.stop()
  // Abort handlers finish their journal entries before acknowledging teardown.
  setImmediate(() => {
    if (guard.intervals.every((x) => x.end !== undefined)) process.send('drained')
  })
})
process.on('disconnect', () => {
  guard.stop()
  process.exit(1)
})
globalThis.fetch = (url, options) =>
  new URL(url.url ?? url).hostname === '127.0.0.1' ? original(url, options) : guard.send(url, options)
