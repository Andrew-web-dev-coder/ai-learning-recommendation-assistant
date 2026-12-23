import { resolve } from 'node:path'
import { readFileSync } from 'node:fs'
import { approval, consume, record, perCall } from './budget.mjs'
import { questions, batch } from './questions.mjs'
import { reviewer, source, checkDeadline } from './review.mjs'
import { summary, peak } from './owner-transport.mjs'

// The former paid entry point is retired. Only a closed, synthetic rehearsal exists.
const [mode, directory, run, exercise = 'normal'] = process.argv.slice(2)
if (
  mode !== '--rehearse' ||
  !directory ||
  !run ||
  !['normal', 'stall', 'expire', 'invalid'].includes(exercise)
) {
  console.error('LIVE disabled')
  process.exit(1)
}
// The OIDC fixture emits startup notices. Keep stdout machine readable.
console.info = console.warn
console.log = console.warn
// This executable owns signal handling until process exit, independently of readline.
const controller = new AbortController()
const { signal } = controller
const stop = () => controller.abort()
process.on('SIGINT', stop)
process.on('SIGTERM', stop)
let file
try {
  file = consume(resolve(directory), approval(run))
} catch {
  console.error('Simulation authorization rejected')
  process.exit(1)
}
const terminal = reviewer(controller)
let cleanup,
  cleanupFailed = false,
  completed = false
const report = { mode: 'MOCK', client: [], phase: 'setup' }
const notify = (event) => process.send?.(event)
try {
  const { fixture } = await import('./fixture.mjs')
  const env = await fixture(
    {
      after: (fn) => {
        cleanup = fn
      },
    },
    10,
    {
      file,
      signal,
      mode: exercise,
      resources: (resources) => notify({ resources }),
      event: (event) => {
        if (event.event === 'start') notify({ started: event.id })
      },
    },
  )
  const cases = batch.map((key, i) => ({
    key,
    user: env.users[i],
    id: crypto.randomUUID(),
    course: ['D05', 'D06', 'D07', 'D16'].includes(key) ? 'lithuanian' : 'python',
    scenario: ['D02', 'D06'].includes(key) ? 'mistake' : 'hint',
  }))
  for (const c of cases) {
    if (['D02', 'D03', 'D06', 'D07'].includes(c.key)) {
      const seed = await c.user(null, { ...c, action: 'seed' })
      if (seed.status !== 201) throw Error()
      const target = c.course === 'python' ? 'Type Conversion' : 'Accusative Case'
      const next = await c.user(questions[c.course === 'python' ? 'D04' : 'D08'], {
        ...c,
        id: crypto.randomUUID(),
        scenario: 'next',
      })
      if (
        next.status !== 200 ||
        next.data.usage !== null ||
        next.data.recommendation?.title !== target ||
        !next.data.text.includes(target)
      )
        throw Error()
    }
    if (c.key === 'D10') {
      if ((await c.user(questions.D04, { ...c, scenario: 'next' })).status !== 200) throw Error()
      if ((await c.user(null, { ...c, action: 'reset' })).status !== 204) throw Error()
    }
  }
  if ((await env.users[0](questions.D13)).status !== 422 || env.samples.length) throw Error()
  const start = performance.now()
  async function turn(c) {
    const row = { key: c.key, start: performance.now() }
    report.client.push(row)
    try {
      signal.throwIfAborted()
      if (c.key === 'D09') checkDeadline(start)
      const r = await c.user(questions[c.key], c)
      row.status = r.status
      row.source = source(c.scenario, r.data.text)
      const target = ['D02', 'D03', 'D06', 'D07'].includes(c.key)
        ? c.course === 'python'
          ? 'Type Conversion'
          : 'Accusative Case'
        : undefined
      if (
        r.status !== 200 ||
        !r.data.usage ||
        r.ms >= 10000 ||
        row.source !== 'mock' ||
        r.data.recommendation?.title !== target
      )
        throw Error()
      return r
    } catch {
      controller.abort()
      throw Error('Stopped')
    } finally {
      row.end = performance.now()
    }
  }
  report.phase = 'batch'
  const results = await Promise.allSettled(cases.map(turn))
  // The backend writes each event before returning HTTP. IPC delivery can lag HTTP.
  const intervals = readFileSync(file, 'utf8')
    .trim()
    .split('\n')
    .map((line) => JSON.parse(line))
    .filter((x) => x.event === 'end')
  if (results.some((r) => r.status === 'rejected') || intervals.length !== 10 || peak(intervals) !== 10)
    throw Error()
  report.batchTransportPeak = peak(intervals)
  report.phase = 'review'
  const answer = terminal.ask(
    'MOCK only. Type continue to rehearse D09 or stop > ',
    exercise === 'expire' ? 100 : 590000 - (performance.now() - start),
  )
  notify({ review: true })
  if ((await answer) !== 'continue') throw Error()
  report.phase = 'follow-up'
  await turn({ ...cases[0], key: 'D09' })
  completed = true
} catch {
  controller.abort()
} finally {
  report.clientPeak = peak(report.client)
  terminal.close()
  // The soft deadline is durable failure evidence, not the end of cleanup.
  // Keep observing the same operation until settlement or the original hard bound.
  const hard = Promise.withResolvers()
  const limit = setTimeout(() => hard.resolve('incomplete'), 16000)
  const deadline = setTimeout(() => {
    report.cleanupTimedOut = true
    try {
      record(file, { event: 'cleanup-timeout', stopped: true, cleanupFailed: true, cleanupStatus: 'pending' })
    } catch {
      report.evidenceFailed = true
    }
  }, 15000)
  try {
    const release = async () => {
      if (cleanup) {
        await cleanup()
        await cleanup()
      }
      return report.cleanupTimedOut ? 'completed-in-grace' : 'completed'
    }
    report.cleanupStatus = await Promise.race([release(), hard.promise])
  } catch {
    report.cleanupStatus = 'rejected'
  } finally {
    clearTimeout(deadline)
  }
  cleanupFailed = report.cleanupStatus !== 'completed'
  report.cleanupFailed = cleanupFailed
  try {
    const events = readFileSync(file, 'utf8')
      .trim()
      .split('\n')
      .map((line) => JSON.parse(line))
    const intervals = events
      .filter((e) => e.event === 'start')
      .map(({ id, start }) => events.find((e) => e.id === id && e.event === 'end') ?? { id, start })
    const pending = events.filter((e) => e.event === 'reserved').length - intervals.length
    Object.assign(report, summary(intervals), { pending, cleanupFailed })
    report.reservedTokens += pending * 4608
    report.reservedCost += pending * perCall
    if (pending || report.unknown || report.dispatched !== 11 || signal.aborted || cleanupFailed)
      completed = false
    report.stopped = !completed
    record(file, { event: 'summary', ...report })
  } catch {
    completed = false
    report.stopped = true
    report.evidenceFailed = true
  }
  process.stdout.write(JSON.stringify(report) + '\n')
  if (!completed) process.exitCode = 1
  process.disconnect?.()
  // After timeout, retain the referenced hard timer even if the last resource
  // closes early. Otherwise natural Node shutdown can reset signal dispositions
  // while the supervisor is still reacting to the final report.
  if (report.cleanupTimedOut) {
    await hard.promise
    process.exit(1)
  }
  clearTimeout(limit)
  if (cleanupFailed) setTimeout(() => process.exit(1), 1000).unref()
}
