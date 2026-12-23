import test from 'node:test'
import assert from 'node:assert/strict'
import { fork, spawnSync } from 'node:child_process'
import { mkdtempSync, readFileSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { once } from 'node:events'
import pg from 'pg'
import { contractDatabaseConfig } from '../contract-environment.mjs'

const script = 'tests/tutor/owner.mjs'
for (const action of [
  'continue',
  'SIGINT',
  'SIGTERM',
  'EOF',
  'expire',
  'stall',
  'invalid',
  'late',
  'cleanup-error',
  'grace-release',
  'grace-error',
  'grace-stuck',
]) {
  test(
    'rehearsal child releases backend, IPC, issuer, DB and role on ' + action,
    { timeout: 60000 },
    async (t) => {
      const directory = mkdtempSync(join(tmpdir(), 'trial-'))
      const run = crypto.randomUUID().replaceAll('-', '')
      const args = [
        '--rehearse',
        directory,
        run,
        ['expire', 'stall', 'invalid'].includes(action) ? action : 'normal',
      ]
      const grace = action.startsWith('grace-')
      const teardown = grace || action === 'late' || action === 'cleanup-error'
      const child = fork(script, args, {
        silent: true,
        ...(teardown && {
          execArgv: ['--import', './tests/tutor/teardown-probe.mjs'],
          env: { ...process.env, TEARDOWN_PROBE: action },
        }),
      })
      const checkpoints = []
      t.after(() => {
        if (child.exitCode === null) child.kill('SIGKILL')
        rmSync(directory, { recursive: true, force: true })
      })
      const inFlight = ['stall', 'invalid'].includes(action)
      let resources,
        triggered,
        output = ''
      let signalledAfterReport = false
      child.stdout.on('data', (data) => {
        output += data
        if (grace && action !== 'grace-stuck' && output.endsWith('\n')) {
          signalledAfterReport = child.kill('SIGINT') && child.kill('SIGTERM')
        }
      })
      child.stderr.resume()
      let timeoutAt
      child.on('message', async (message) => {
        if (message.checkpoint === 'timeout') {
          timeoutAt = performance.now()
          for (const signal of ['SIGTERM', 'SIGINT', 'SIGTERM', 'SIGINT']) {
            assert.ok(child.kill(signal))
            await new Promise((resolve) => setImmediate(resolve))
          }
          child.send('release')
        }
        if (message.checkpoint) checkpoints.push(message.checkpoint)
        if (message.resources) resources = message.resources
        if (message.review || (inFlight && message.started === 10)) {
          triggered = performance.now()
          if (teardown || action === 'continue') child.stdin.write('continue\n')
          else if (action === 'EOF') child.stdin.end()
          else if (action !== 'expire' && action !== 'invalid')
            child.kill(action === 'stall' ? 'SIGTERM' : action)
        }
      })
      const [code] = await once(child, 'close')
      if (grace) {
        assert.ok(timeoutAt - triggered >= 15000)
        assert.ok(performance.now() - timeoutAt < 3000)
      } else
        assert.ok(
          triggered && performance.now() - triggered < 5000,
          'must reach checkpoint and exit promptly',
        )
      assert.equal(child.connected, false)
      assert.equal(code, action === 'continue' ? 0 : 1)
      const report = JSON.parse(output)
      assert.equal(report.cleanupFailed, grace || action === 'cleanup-error')
      if (grace) {
        assert.equal(report.cleanupTimedOut, true)
        assert.equal(signalledAfterReport, action !== 'grace-stuck')
        assert.equal(
          report.cleanupStatus,
          { 'grace-release': 'completed-in-grace', 'grace-error': 'rejected', 'grace-stuck': 'incomplete' }[
            action
          ],
        )
        assert.deepEqual(checkpoints, ['DATABASE', 'ROLE', 'timeout'])
      } else if (teardown) assert.deepEqual(checkpoints, ['DATABASE', 'ROLE'])
      assert.equal(report.active, 0)
      assert.equal(report.peak, 10)
      assert.equal(report.stopped, action !== 'continue')
      assert.equal(report.dispatched, teardown || action === 'continue' ? 11 : 10)
      assert.equal(report.unknown, inFlight ? 10 : 0)
      if (inFlight) {
        assert.equal(report.reservedTokens, 46080)
        assert.equal(report.reservedCost, 56320)
      } else assert.equal(report.batchTransportPeak, 10)
      const path = join(directory, run + '.jsonl')
      const evidence = readFileSync(path, 'utf8')
      assert.equal(JSON.parse(evidence.trim().split('\n').at(-1)).event, 'summary')
      assert.deepEqual(JSON.parse(evidence.trim().split('\n').at(-1)), { event: 'summary', ...report })
      assert.doesNotMatch(evidence, /Example|cookie|fixture-only|question|Bearer|session/i)
      assert.throws(() => process.kill(resources.backend, 0), { code: 'ESRCH' })
      for (const url of [resources.origin, resources.issuer])
        await assert.rejects(
          fetch(url, { signal: AbortSignal.timeout(1000) }),
          (e) => e.cause?.code === 'ECONNREFUSED',
        )
      const db = new pg.Client({ ...contractDatabaseConfig(), database: 'postgres' })
      await db.connect()
      try {
        const { rows } = await db.query(
          'SELECT datname FROM pg_database WHERE datname=$1 UNION ALL SELECT rolname FROM pg_roles WHERE rolname=$2',
          [resources.database, 'runtime_' + resources.database],
        )
        assert.deepEqual(rows, [])
      } finally {
        await db.end()
      }
      const replay = spawnSync(process.execPath, [script, ...args], { timeout: 3000 })
      assert.equal(replay.status, 1)
      assert.match(String(replay.stderr), /authorization rejected/)
      assert.equal(readFileSync(path, 'utf8'), evidence)
      console.log(
        action,
        JSON.stringify({
          cleanupStatus: report.cleanupStatus,
          elapsed: Math.round(performance.now() - triggered),
          peak: report.peak,
          dispatched: report.dispatched,
          unknown: report.unknown,
          stopped: report.stopped,
        }),
      )
    },
  )
}
