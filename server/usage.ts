import type { requestFailure } from './http-errors.ts'
import type { AssistantResponse } from './assistant-service.ts'

// One mutable counter per HTTP request. No prompt, response body or identity.
export interface Trace {
  dispatches: number
  course?: string
  topic?: string
  usage?: AssistantResponse['usage']
}

const capacity = 1000
const models = ['gpt-4.1-mini', 'gpt-4.1', 'gpt-4o-mini', 'gpt-5-mini', 'gpt-6-luna', 'synthetic-tutor-v1']

function setting(raw: string | undefined, max: number, min = 0) {
  if (raw && /^\d+$/.test(raw) && Number(raw) >= min && Number(raw) <= max) return Number(raw)
}

function configuration(env: NodeJS.ProcessEnv) {
  const model = models.find((name) => name === env.OPENAI_MODEL && name !== env.OPENAI_API_KEY) ?? 'unknown'
  const input = setting(env.AI_INPUT_CENTS_PER_MILLION, 4000)
  const output = setting(env.AI_OUTPUT_CENTS_PER_MILLION, 4000)
  const date = env.AI_PRICE_DATE
  const price =
    model !== 'unknown' &&
    model === env.AI_PRICE_MODEL &&
    input !== undefined &&
    output !== undefined &&
    date &&
    /^\d{4}-\d\d-\d\d$/.test(date) &&
    Number.isFinite(Date.parse(date)) &&
    new Date(date).toISOString().startsWith(date)
      ? { input, output, date }
      : null
  return {
    model,
    price,
    errorPercent: setting(env.AI_ERROR_PERCENT, 100, 1) ?? 20,
    latencyMs: setting(env.AI_P95_MS, 600000, 1) ?? 10000,
  }
}

function sample(
  trace: Trace,
  failed: boolean,
  duration_ms: number,
  price: ReturnType<typeof configuration>['price'],
) {
  const course = trace.course === 'PYTHON' || trace.course === 'LITHUANIAN' ? trace.course : null
  const topic = course && trace.topic && /^[1-9]\d{0,18}$/.test(trace.topic) ? trace.topic : null
  const u = trace.usage
  // Bound sums and integer hundred-millionths of a dollar across the entire window.
  const known =
    trace.dispatches > 0 &&
    u &&
    [u.input_tokens, u.output_tokens, u.total_tokens].every(
      (n) => Number.isSafeInteger(n) && n >= 0 && n <= 1e9,
    ) &&
    u.input_tokens + u.output_tokens === u.total_tokens
  const units = known && price ? u.input_tokens * price.input + u.output_tokens * price.output : null
  return {
    failed,
    duration_ms,
    course,
    topic,
    dispatches: trace.dispatches,
    usage: !trace.dispatches ? 'not_applicable' : known ? 'known' : 'unknown',
    input_tokens: known ? u.input_tokens : null,
    output_tokens: known ? u.output_tokens : null,
    units,
  }
}

type Sample = ReturnType<typeof sample>

function popular(rows: Sample[], field: 'course' | 'topic') {
  const counts = new Map<string, number>()
  for (const row of rows) {
    const id = row[field]
    if (id) counts.set(id, (counts.get(id) ?? 0) + 1)
  }
  return Array.from(counts, ([id, requests]) => ({ id, requests })).sort((a, b) => b.requests - a.requests)
}

export function createMonitor(env: NodeJS.ProcessEnv, write = (line: string) => console.log(line)) {
  const { model, price, errorPercent, latencyMs } = configuration(env)
  const rows: Sample[] = []
  const tariff = { provider: 'openai', model, currency: 'USD', price_date: price?.date ?? null }

  // For nearest-rank p95, a breach means fewer than ceil(.95 N) samples below the limit.
  function health() {
    const total = rows.length
    let failed = 0
    let below = 0
    for (const row of rows) {
      if (row.failed) failed++
      if (row.duration_ms < latencyMs) below++
    }
    const alerts = []
    if (total && failed * 100 >= errorPercent * total) alerts.push('error_rate')
    if (below < Math.ceil(total * 0.95)) alerts.push('latency')
    return { failed, alerts }
  }

  function snapshot() {
    const total = rows.length
    const { failed, alerts } = health()
    const times = rows.map((r) => r.duration_ms).sort((a, b) => a - b)
    const percentile = (p: number) => times[Math.ceil(total * p) - 1] ?? null
    const known = rows.filter((r) => r.usage === 'known')
    const priced = known.filter((r) => r.units !== null)
    const sum = (field: 'input_tokens' | 'output_tokens' | 'units' | 'dispatches' | 'duration_ms') =>
      rows.reduce((n, r) => n + (r[field] ?? 0), 0)
    return {
      ...tariff,
      capacity,
      total,
      successful: total - failed,
      failed,
      dispatches: sum('dispatches'),
      error_rate: total ? failed / total : null,
      average_ms: total ? sum('duration_ms') / total : null,
      p50_ms: percentile(0.5),
      p95_ms: percentile(0.95),
      known_usage: known.length,
      unknown_usage: rows.filter((r) => r.usage === 'unknown').length,
      not_dispatched: rows.filter((r) => !r.dispatches).length,
      input_tokens: known.length ? sum('input_tokens') : null,
      output_tokens: known.length ? sum('output_tokens') : null,
      priced_requests: priced.length,
      estimated_cost: priced.length ? sum('units') / 1e8 : null,
      courses: popular(rows, 'course'),
      topics: popular(rows, 'topic'),
      thresholds: { error_percent: errorPercent, p95_ms: latencyMs },
      alerts,
    }
  }

  function record(
    trace: Trace,
    correlation_id: string,
    status: number | null,
    error: NonNullable<ReturnType<typeof requestFailure>> | 'request_aborted' | null,
    duration_ms: number,
  ) {
    try {
      const row = sample(trace, !!error || status === null || status >= 400, duration_ms, price)
      rows.push(row)
      if (rows.length > capacity) rows.shift()
      const { alerts } = health()
      const { units, ...fields } = row
      write(
        JSON.stringify({
          event: 'assistant_usage',
          severity: alerts.length ? 'error' : 'info',
          alerts,
          correlation_id,
          status,
          error,
          requests: 1,
          ...tariff,
          ...fields,
          estimated_cost: units === null ? null : units / 1e8,
        }),
      )
    } catch {
      /* Best effort only. Never log exception details. */
    }
  }
  return { record, snapshot }
}

export const monitor = createMonitor(process.env)
