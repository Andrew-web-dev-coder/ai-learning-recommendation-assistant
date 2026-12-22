import test from 'node:test'
import assert from 'node:assert/strict'
import { stats } from './fixture.mjs'
test('nearest rank including a single observation and even-sized samples', () => {
  assert.deepEqual(stats([4]), { min: 4, mean: 4, p50: 4, p95: 4, p99: 4, max: 4 })
  assert.deepEqual(stats(Array.from({ length: 100 }, (_, i) => 100 - i)), {
    min: 1,
    mean: 50.5,
    p50: 50,
    p95: 95,
    p99: 99,
    max: 100,
  })
})

import { authorized, budget, policy } from './budget.mjs'
import { batch, questions } from './questions.mjs'

test('owner opt-in is explicit and unavailable in CI', () => {
  const env = { OPENAI_MODEL: 'fixture', OPENAI_API_KEY: 'fixture' }
  assert.equal(authorized(env), false)
  env.AND33_OWNER = 'approve-11-50688'
  assert.equal(authorized(env), false)
  Object.assign(env, {
    OPENAI_MODEL: policy.model,
    OPENAI_API_KEY: 'fixture-only',
    AND33_OWNER: 'simulation-only',
  })
  assert.equal(authorized(env), true)
  assert.equal(authorized({ ...env, CI: 'true' }), false)
})

test('trial reserves once per allowed question, aborts on overspend and blocks retries', () => {
  const body = (key, instructions = '') =>
    JSON.stringify({
      model: policy.model,
      input: JSON.stringify({
        message: questions[key],
        progress: { recentResults: key === 'L09' ? [] : [false] },
        history: key === 'D09' ? [{ user: questions.D01, assistant: 'Example' }] : [],
      }),
      instructions,
      max_output_tokens: 512,
      store: false,
    })
  const ledger = budget()
  for (const [i, key] of [...batch, 'D09'].entries()) assert.equal(ledger.reserve(body(key)), i + 1)
  assert.throws(() => ledger.reserve(body('D01')))
  for (const invalid of [body('D12'), body('D02', 'ž'.repeat(1800)), body('D01')]) {
    const trial = budget()
    trial.reserve(body('D01'))
    assert.throws(() => trial.reserve(invalid))
    assert.throws(() => trial.reserve(body('D03')))
  }
})
