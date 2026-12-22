import assert from 'node:assert/strict'
import test from 'node:test'
import { fixture, round, stats } from './fixture.mjs'

async function wave(env, name, jobs, expected, serialUsers = 0) {
  const before = env.providerCalls()
  const offset = env.samples.length
  const start = performance.now()
  const results = []
  if (serialUsers) {
    for (const job of jobs) results.push(await job())
  } else results.push(...(await Promise.all(jobs.map((job) => job()))))
  const elapsed = performance.now() - start
  const status = results.map((r) => r.status)
  const calls = env.providerCalls() - before
  const samples = env.samples.slice(offset)
  const span = samples.at(-1)?.start - samples[0]?.start
  console.log(
    JSON.stringify({
      name,
      users: serialUsers || jobs.length,
      requests: jobs.length,
      status,
      successes: status.filter((s) => s === 200).length,
      failed: status.filter((s) => s === 502).length,
      rejected: status.filter((s) => s === 429 || s === 503).length,
      timedOut: status.filter((s) => s === 504).length,
      calls,
      ms: stats(results.map((r) => r.ms)),
      rps: round((1000 * jobs.length) / elapsed),
      dispatchSpanMs: round(span),
    }),
  )
  assert.deepEqual(status.toSorted(), expected.toSorted())
  assert.equal(calls, status.filter((s) => s !== 429 && s !== 503).length)
  assert.equal(samples.length, calls)
  for (const { status, data, retry } of results) {
    if (status === 200) assert.equal(data.text, 'Example')
    if (status === 503) assert.equal(retry, '2')
    if (status === 429) assert.ok(Number(retry) > 0)
    if (status === 502) assert.equal(data.message, 'Assistant provider failed')
    if (status === 504) assert.equal(data.message, 'Assistant timed out')
  }
  if (name.startsWith('load'))
    assert.equal(samples.at(-1).active, jobs.length, 'Provider wave did not overlap')
  return samples
}

test('MOCK baseline, concurrent turns, provider failures and real quotas', async (t) => {
  const env = await fixture(t, 11)
  console.log(process.version, process.platform, process.arch, env.postgres)
  const ok = (n) => Array(n).fill(200)
  for (const n of [1, 5, 10]) {
    const ids = env.users.slice(0, n).map(() => crypto.randomUUID())
    const jobs = (phase) =>
      ids.map(
        (id, i) => () =>
          env.users[i](`Load ${n} user ${i} ${phase}`, { id, course: i % 2 ? 'lithuanian' : 'python' }),
      )
    const initial = await wave(env, 'load ' + n, jobs('first'), ok(n))
    assert.ok(initial.every((x) => x.history.length === 0))
    const follow = await wave(env, 'load ' + n + ' follow', jobs('again'), ok(n))
    for (const sample of follow)
      assert.deepEqual(sample.history, [
        { user: sample.message.replace('again', 'first'), assistant: 'Example' },
      ])
  }
  await wave(
    env,
    'errors',
    [() => env.users[0]('timeout fixture'), () => env.users[1]('outage fixture')],
    [504, 502],
  )
  // A separate IP window keeps the 40/minute ceiling intact.
  const pressure = await fixture(t, 11)
  await wave(
    pressure,
    'capacity',
    pressure.users.map((user, i) => async () => {
      const result = await user('Load capacity ' + i)
      if (result.status === 503) pressure.releaseLoad()
      return result
    }),
    [...ok(10), 503],
  )
  await wave(
    pressure,
    'learner',
    Array.from({ length: 12 }, () => () => pressure.users[0]('Rate probe')),
    [...ok(11), 429],
    1,
  )
  // The rejected learner request also consumed an IP slot. Alternate two other users.
  await wave(
    pressure,
    'IP',
    Array.from({ length: 18 }, (_, i) => () => pressure.users[1 + (i % 2)]('IP probe')),
    [...ok(17), 429],
    2,
  )
})
