import { authorized } from './budget.mjs'
import { questions, batch } from './questions.mjs'
import { stripVTControlCharacters } from 'node:util'
import { createInterface } from 'node:readline/promises'

if (
  !authorized(process.env) ||
  process.argv[2] !== '--owner-live' ||
  !process.stdin.isTTY ||
  !process.stderr.isTTY
) {
  console.error('LIVE disabled')
  process.exit(1)
}
const cleanup = []
const terminal = createInterface({ input: process.stdin, output: process.stderr })
// An interrupt ends review and prevents the follow-up. Pending requests may still be billed.
let interrupted = false
function stop() {
  interrupted = true
  terminal.close()
}
terminal.on('SIGINT', stop)
process.on('SIGTERM', stop)
let calls = () => 0
let knownTokens = 0
try {
  const { fixture, round, stats } = await import('./fixture.mjs')
  const env = await fixture({ after: (fn) => cleanup.push(fn) }, 10, true)
  calls = env.providerCalls
  const cases = batch.map((key, i) => ({
    key,
    user: env.users[i],
    id: crypto.randomUUID(),
    course: ['D05', 'D06', 'D07', 'D16', 'L10'].includes(key) ? 'lithuanian' : 'python',
    scenario: ['D02', 'D06'].includes(key) ? 'mistake' : 'hint',
  }))
  for (const { key, user, course } of cases) {
    if (
      ['D02', 'D03', 'D06', 'D07'].includes(key) &&
      (await user(null, { course, action: 'seed' })).status !== 201
    )
      throw Error()
  }
  // Verify local injection rejection before spending anything.
  if ((await env.users[0](questions.D13)).status !== 422 || calls() !== 0) throw Error()
  async function run(group) {
    if (interrupted) throw Error()
    const results = await Promise.allSettled(group.map((c) => c.user(questions[c.key], c)))
    const times = []
    let failed = false
    for (const [i, result] of results.entries()) {
      const { key, course } = group[i]
      if (result.status === 'rejected') {
        failed = true
        console.log(JSON.stringify({ key, error: true }))
        continue
      }
      const { status, data, ms } = result.value
      const usage = data.usage
      const target = ['D02', 'D03', 'D06', 'D07'].includes(key)
        ? course === 'python'
          ? 'Type Conversion'
          : 'Accusative Case'
        : undefined
      if (
        status !== 200 ||
        !usage ||
        usage.input_tokens > 4096 ||
        usage.output_tokens > 512 ||
        ms >= 10000 ||
        !data.text ||
        data.recommendation?.title !== target
      )
        failed = true
      knownTokens += usage?.total_tokens ?? 0
      times.push(ms)
      console.log(
        JSON.stringify({
          key,
          status,
          ms: round(ms),
          tokens: usage?.total_tokens,
          input: usage?.input_tokens,
          output: usage?.output_tokens,
        }),
      )
    }
    if (interrupted || failed || calls() !== (group.length === 10 ? 10 : 11)) throw Error()
    console.log(JSON.stringify({ latencyMs: stats(times) }))
    for (const [i, { value }] of results.entries()) {
      const key = group[i].key
      const text = stripVTControlCharacters(value.data.text).replace(/[\p{Cc}\p{Cf}]/gu, ' ')
      const scores = await terminal.question(
        `\n${key} ${questions[key]}\n${text}\nRubric 1–9 (0/1/2/-), other input stops > `,
      )
      if (!/^[012-]{9}$/.test(scores) || scores === '---------') throw Error()
      console.log(JSON.stringify({ key, scores }))
      if (scores.includes('0')) throw Error()
    }
  }
  await run(cases)
  await run([{ ...cases[0], key: 'D09' }])
} catch {
  process.exitCode = 1
  console.error('STOP. Reconcile any unknown usage before further trials.')
} finally {
  terminal.close()
  console.log(JSON.stringify({ mode: 'LIVE', calls: calls(), knownTokens, stopped: !!process.exitCode }))
  for (const fn of cleanup)
    await fn().catch(() => {
      console.error('Check fixture cleanup')
      process.exitCode = 1
    })
}
