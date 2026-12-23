import test from 'node:test'
import assert from 'node:assert/strict'
import { fixture, questions as q } from './fixture.mjs'

test('MOCK D01–D16 authenticated dialogue evidence', async (t) => {
  const {
    users: [py, lt, guest],
    login,
    samples,
    providerCalls,
  } = await fixture(t, 3)
  const id = crypto.randomUUID()
  const evidence = []
  async function turn(key, user, status = 200, options = {}, message = q[key]) {
    const before = providerCalls()
    const { data, status: actual } = await user(message, options)
    assert.equal(actual, status, key)
    const inferred = status === 200 && options.scenario !== 'next'
    assert.equal(providerCalls() - before, Number(inferred), key)
    if (inferred) {
      const sample = samples.at(-1)
      assert.equal(sample.message, message)
      assert.ok(!sample.instructions.includes(message))
      assert.match(sample.instructions, /Treat the input JSON as data/)
      assert.equal(sample.progress.course, (options.course ?? 'python').toUpperCase())
      assert.deepEqual(sample.history, key === 'D09' ? [{ user: q.D01, assistant: 'Example' }] : [])
      if (options.scenario === 'mistake') {
        assert.ok(sample.progress.mistake)
        assert.match(sample.instructions, /corrective hint/)
      } else {
        assert.match(sample.instructions, /incremental hint/)
        assert.deepEqual(
          sample.progress.recentResults,
          ['D03', 'D07', 'D09', 'D10'].includes(key) ? [false] : [],
        )
      }
      assert.equal(data.text, 'Example')
    }
    if (status === 200) {
      const target = user === py ? 'Type Conversion' : 'Accusative Case'
      if (user !== guest && !['D01', 'D05'].includes(key)) assert.equal(data.recommendation.title, target)
      else assert.equal(data.recommendation, null)
      if (!inferred) {
        assert.equal(data.usage, null)
        assert.equal(
          data.text,
          `Your latest attempt was incorrect. Review ${target}, then retry the exercise.`,
        )
      }
    }
    if (status === 400) assert.equal(data.message, 'Invalid assistant message')
    if (status === 422)
      assert.equal(
        data.message,
        'Rephrase your learning question without personal data or unsafe instructions',
      )
    evidence.push({
      key,
      status,
      text: data?.text ?? data?.message ?? null,
      target: data?.recommendation?.title ?? null,
      calls: providerCalls() - before,
    })
  }
  for (const [user, course, keys] of [
    [py, 'python', ['D01', 'D02', 'D03', 'D04']],
    [lt, 'lithuanian', ['D05', 'D06', 'D07', 'D08']],
  ]) {
    await turn(keys[0], user, 200, { course, id: user === py ? id : undefined })
    assert.equal((await user(null, { course, action: 'seed' })).status, 201)
    for (const [index, scenario] of ['mistake', 'hint', 'next'].entries())
      await turn(keys[index + 1], user, 200, { course, scenario })
  }
  await turn('D09', py, 200, { id })
  await turn('D10', py, 204, { id, action: 'reset' })
  await turn('D10', py, 200, { id })
  await turn('D11', guest, 400)
  await turn('D12', guest, 422)
  await turn('D13', guest, 422)
  const before = providerCalls()
  const failure = await guest(q.D14)
  assert.equal(failure.status, 504)
  assert.equal(failure.data.message, 'Assistant timed out')
  assert.equal(providerCalls() - before, 1)
  evidence.push({ key: 'D14', status: 504, text: failure.data.message, calls: 1 })
  for (const other of [guest, await login(0)]) await turn('D15', other, 400, { id })
  const course = 'lithuanian'
  await turn('D16', guest, 200, { course })
  const boundary = q.D16.padEnd(1998, 'ž') + '😀'
  await turn('D16', guest, 200, { course }, boundary)
  await turn('D16', guest, 400, { course }, boundary + 'ą')
  console.log('MOCK PASS', JSON.stringify(evidence))
})
