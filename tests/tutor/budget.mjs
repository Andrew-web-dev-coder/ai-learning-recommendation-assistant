import { appendFileSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { isDeepStrictEqual } from 'node:util'
import { batch, questions } from './questions.mjs'

// No real model has an approved tariff, tokenizer or framing guarantee.
// The only supported contract belongs to the in-memory simulator.
export const policy = Object.freeze({
  model: 'synthetic-tutor-v1',
  encoding: 'synthetic-byte-v1',
  framing: 32,
  inputRate: 1,
  outputRate: 3,
  currency: 'test-microcredits',
  maxCost: 61952,
  inputLimit: 4096,
  outputLimit: 512,
  calls: 11,
  maxTokens: 50688,
  retries: 0,
})
export const perCall = policy.inputRate * policy.inputLimit + policy.outputRate * policy.outputLimit
export const authorized = (env) =>
  !env.CI &&
  env.AND33_OWNER === 'simulation-only' &&
  env.OPENAI_MODEL === policy.model &&
  env.OPENAI_API_KEY === 'fixture-only'

export function approval(run) {
  return { run, ...policy }
}
export function consume(directory, permit) {
  const run = permit.run
  if (!/^[a-f0-9]{32}$/.test(run) || !isDeepStrictEqual(permit, approval(run)))
    throw Error('Invalid simulation permit')
  // Exclusive creation consumes this run before any fixture or dispatch. Never unlink on stop.
  const file = join(directory, run + '.jsonl')
  writeFileSync(file, JSON.stringify({ event: 'consumed', ...permit }) + '\n', {
    flag: 'wx',
    mode: 0o600,
    flush: true,
  })
  return file
}

export function record(file, event) {
  appendFileSync(file, JSON.stringify(event) + '\n', { flush: true })
}

// Only the fictional encoding defines one unit per serialized byte plus a fixed envelope.
export const units = (body) => Buffer.byteLength(body) + policy.framing
export function budget() {
  const remaining = new Set([...batch, 'D09'])
  let stopped = false
  return {
    stop() {
      stopped = true
    },
    reserve(body) {
      try {
        const { input, instructions, store, max_output_tokens, model } = JSON.parse(body)
        const { message, progress, history } = JSON.parse(input)
        const key =
          message === questions.D03 && progress?.recentResults?.length === 0
            ? 'L09'
            : [...batch, 'D09'].find((id) => questions[id] === message)
        const count = policy.calls - remaining.size + 1
        if (
          stopped ||
          model !== policy.model ||
          store !== false ||
          max_output_tokens !== policy.outputLimit ||
          typeof instructions !== 'string' ||
          Buffer.byteLength(input) + Buffer.byteLength(instructions) > 3584 ||
          units(body) > policy.inputLimit ||
          count * perCall > policy.maxCost ||
          count * 4608 > policy.maxTokens ||
          (key !== 'D09' && history?.length > 0) ||
          (key === 'D03' && !isDeepStrictEqual(progress?.recentResults, [false])) ||
          (key === 'D09' &&
            (count !== 11 ||
              history?.length !== 1 ||
              history[0].user !== questions.D01 ||
              !history[0].assistant)) ||
          !remaining.delete(key)
        )
          throw Error()
        return count
      } catch {
        stopped = true
        throw Error('Trial stopped')
      }
    },
  }
}
