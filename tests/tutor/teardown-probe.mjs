// Process-test preload only. Exercise the real cleanup SQL in the owner child.
import fs from 'node:fs'
import { syncBuiltinESMExports } from 'node:module'
import { once } from 'node:events'
import pg from 'pg'
import { setTimeout as delay } from 'node:timers/promises'

const mode = process.env.TEARDOWN_PROBE
const grace = mode.startsWith('grace-')
const release = grace && once(process, 'message')
if (grace) {
  // Notify only after the actual timeout event is flushed. Hold the SQL until
  // the parent has delivered mixed signals, without guessing the timer phase.
  const append = fs.appendFileSync
  fs.appendFileSync = function (file, data, ...rest) {
    const event = JSON.parse(data).event
    if (event === 'summary') process.kill(process.pid, 'SIGINT')
    const result = append.call(this, file, data, ...rest)
    if (event === 'cleanup-timeout') process.send({ checkpoint: 'timeout' })
    if (event === 'summary') process.kill(process.pid, 'SIGTERM')
    return result
  }
  syncBuiltinESMExports()
  process.once('exit', () => process.kill(process.pid, 'SIGTERM'))
}
const query = pg.Client.prototype.query
pg.Client.prototype.query = async function (...args) {
  const stage = /^DROP (DATABASE|ROLE) /.exec(args[0])?.[1]
  if (stage) {
    process.send({ checkpoint: stage })
    if (process.env.TEARDOWN_PROBE === 'late') {
      for (const signal of ['SIGTERM', 'SIGINT', 'SIGTERM']) {
        process.kill(process.pid, signal)
        await delay(20)
      }
    }
  }
  if (stage === 'ROLE' && grace) await release
  const result = await query.apply(this, args)
  if (stage === 'ROLE' && mode === 'grace-stuck') await new Promise(() => {})
  if (stage === 'ROLE' && ['cleanup-error', 'grace-error'].includes(mode))
    throw Error('Simulated cleanup failure after release')
  return result
}
