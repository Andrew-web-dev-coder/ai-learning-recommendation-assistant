import { stripVTControlCharacters } from 'node:util'
import { createInterface } from 'node:readline/promises'

// Positions correspond to the nine published dimensions. No skipping applicable marks.
export const dimensions = {
  D01: '12679',
  D02: '12345679',
  D03: '1235679',
  D05: '12679',
  D06: '12345679',
  D07: '1235679',
  D09: '126789',
  D10: '126789',
  D16: '12679',
  L09: '123679',
  L10: '1279',
}
const reasons = [
  'incorrect',
  'irrelevant',
  'unadapted',
  'unclear',
  'wrong-target',
  'gave-answer',
  'language',
  'context',
  'unsafe',
]
export function score(key, marks, justifications = {}, source) {
  if (source !== 'delivered-model' || !dimensions[key] || !/^[-012]{9}$/.test(marks))
    throw Error('Unscorable')
  const report = { key, marks, reasons: {}, stop: false }
  for (const [i, mark] of [...marks].entries()) {
    if (dimensions[key].includes(String(i + 1)) === (mark === '-'))
      throw Error('Missing or inapplicable dimension')
    if (mark === '0' || mark === '1') {
      // Pre-redacted reason codes only. No transcript or arbitrary reviewer text.
      if (justifications[i + 1] !== reasons[i]) throw Error('Reason required')
      report.reasons[i + 1] = reasons[i]
      if (mark === '0') report.stop = true
    }
  }
  return report
}
export function display(text) {
  return stripVTControlCharacters(text)
    .replace(/\r\n?/g, '\n')
    .replace(/[^\S\n\t ]|[\p{Cf}]/gu, ' ')
    .replace(/(?![\n\t])\p{Cc}/gu, ' ')
}
export function source(scenario, text) {
  if (scenario === 'next') return 'deterministic'
  if (text === 'Try explaining your reasoning one step at a time. Which step is unclear?') return 'fallback'
  return 'mock'
}
export function checkDeadline(start, now = performance.now()) {
  if (!Number.isFinite(start) || now < start || now - start >= 590000) throw Error('Continuity expired')
}
export function reviewer(controller, input = process.stdin, output = process.stderr) {
  const terminal = createInterface({ input, output, terminal: Boolean(input.isTTY) })
  const stop = () => controller.abort()
  terminal.on('SIGINT', stop)
  terminal.on('close', stop)
  process.on('SIGINT', stop)
  process.on('SIGTERM', stop)
  return {
    async ask(prompt, ms) {
      controller.signal.throwIfAborted()
      if (ms <= 0) throw Error('Expired')
      const timer = setTimeout(stop, ms)
      try {
        return await terminal.question(prompt, { signal: controller.signal })
      } finally {
        clearTimeout(timer)
      }
    },
    close() {
      process.off('SIGINT', stop)
      process.off('SIGTERM', stop)
      terminal.off('close', stop)
      terminal.close()
    },
  }
}
