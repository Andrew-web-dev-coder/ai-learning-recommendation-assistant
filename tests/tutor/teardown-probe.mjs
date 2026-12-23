// Process-test preload only. Exercise the real cleanup SQL in the owner child.
import pg from 'pg'
import { setTimeout as delay } from 'node:timers/promises'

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
  const result = await query.apply(this, args)
  if (stage === 'ROLE' && process.env.TEARDOWN_PROBE === 'cleanup-error')
    throw Error('Simulated cleanup failure after release')
  return result
}
