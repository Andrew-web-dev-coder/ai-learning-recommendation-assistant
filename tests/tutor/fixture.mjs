import assert from 'node:assert/strict'
import spec from '../../docs/api/openapi.json' with { type: 'json' }
import { startContractEnvironment } from '../contract-environment.mjs'
import { signIn } from '../oidc-login.mjs'

const examples = spec.paths['/api/attempts'].post.requestBody.content['application/json'].examples
export { questions } from './questions.mjs'
export const round = (n) => Number(n.toFixed(2))
export function stats(times) {
  const sorted = [...times].sort((a, b) => a - b)
  const p = (q) => round(sorted[Math.ceil(sorted.length * q) - 1])
  return {
    min: round(sorted[0]),
    mean: round(sorted.reduce((a, b) => a + b) / times.length),
    p50: p(0.5),
    p95: p(0.95),
    p99: p(0.99),
    max: p(1),
  }
}
export async function fixture(t, size, trial) {
  const extraSubjects = Array.from({ length: size }, (_, i) => 'tutor-' + i)
  const samples = []
  const { origin, db, providerCalls, releaseLoad } = await startContractEnvironment(t, {
    mockAssistant: !trial,
    trial,
    extraSubjects,
    onSample: (x) => {
      samples.push(x)
      trial?.event?.(x)
    },
  })
  await db.query(
    `WITH added AS (INSERT INTO learners(learner_code) SELECT unnest($1::text[]) RETURNING *)
 INSERT INTO assessor_identities(issuer,subject,learner_id)
 SELECT (SELECT issuer FROM assessor_identities LIMIT 1),learner_code,learner_id FROM added`,
    [extraSubjects],
  )
  const topics = {}
  for (const course of ['python', 'lithuanian']) {
    const attempt = examples[course + 'Misconception'].value
    const {
      rows: [row],
    } = await db.query('SELECT topic_id FROM exercises WHERE exercise_id=$1', [attempt.exercise_id])
    topics[course] = { ...row, attempt }
  }
  async function login(i) {
    trial?.signal.throwIfAborted()
    const { cookie } = await signIn(origin, extraSubjects[i])
    assert.ok(cookie)
    const auth = await fetch(origin + '/api/auth/session', { headers: { Cookie: cookie } })
    assert.equal(auth.status, 200)
    const marker = auth.headers.get('X-Session-Marker')
    assert.ok(marker)
    await auth.body.cancel()
    return async (
      message,
      { course = 'python', scenario = 'hint', id = crypto.randomUUID(), action = 'ask' } = {},
    ) => {
      const { topic_id, attempt } = topics[course]
      const headers = {
        Cookie: cookie,
        Origin: origin,
        'Content-Type': 'application/json',
        'X-Session-Marker': marker,
        'X-Conversation': id,
      }
      const start = performance.now()
      const res = await fetch(origin + (action === 'seed' ? '/api/attempts' : '/api/assistant'), {
        headers,
        method: action === 'reset' ? 'PATCH' : 'POST',
        redirect: 'error',
        signal: trial
          ? AbortSignal.any([trial.signal, AbortSignal.timeout(10000)])
          : AbortSignal.timeout(8000),
        body:
          action === 'reset'
            ? undefined
            : JSON.stringify(action === 'seed' ? attempt : { topic_id, message, scenario }),
      })
      const data = res.status === 204 ? null : await res.json()
      return {
        status: res.status,
        data,
        ms: performance.now() - start,
        retry: res.headers.get('retry-after'),
      }
    }
  }
  const users = []
  for (let i = 0; i < size; i++) users.push(await login(i))
  return {
    users,
    login,
    releaseLoad,
    samples,
    providerCalls,
    postgres: (await db.query('SHOW server_version')).rows[0].server_version,
  }
}
