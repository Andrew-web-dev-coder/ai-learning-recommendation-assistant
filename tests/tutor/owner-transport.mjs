// Only the explicitly authorized disposable backend loads this file.
import { authorized, budget } from './budget.mjs'
if (!process.send || !authorized(process.env)) throw Error('Trial disabled')
Object.assign(process.env, {
  AI_ASSISTANT_ENABLED: 'true',
  AI_MAX_OUTPUT_TOKENS: '512',
  AI_REQUEST_TIMEOUT_MS: '9900',
})
const original = globalThis.fetch
const ledger = budget()
globalThis.fetch = async (url, options) => {
  if (new URL(url.url ?? url).hostname === '127.0.0.1') return original(url, options)
  try {
    if (url !== 'https://api.openai.com/v1/responses' || options.redirect !== 'error') throw Error()
    const count = ledger.reserve(options.body)
    process.send(count)
    const response = await original(url, options)
    if (!response.ok) {
      ledger.stop()
      await response.body?.cancel()
      throw Error()
    }
    return response
  } catch {
    ledger.stop()
    throw Error('Trial stopped')
  }
}
