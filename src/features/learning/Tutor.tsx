import { useCallback, useContext, useEffect, useLayoutEffect, useRef, useState, type FormEvent } from 'react'
import { SessionMarker } from '../../app/sessionMarker'
import { Button } from '../../shared/Button'
import { isPathId } from '../../shared/ids'

type Topic = { topic_id: string; title: string }
type Turn = { id: number; question: string; reply: string; scenario: string }

export function Tutor({ topics }: { topics: Topic[] }) {
  const [selected, select] = useState(topics[0].topic_id)
  const topic = topics.find((item) => item.topic_id === selected) ?? topics[0]
  return (
    <details className="tutor">
      <summary>Ask the learning assistant</summary>
      <p>
        AI hints can be wrong. Use practice examples only. Messages and recent turns may be sent to OpenAI.
        Chat clears after 10 minutes, when you change topics or when you leave this course.
      </p>
      <label>
        Topic
        <select value={topic.topic_id} onChange={(event) => select(event.target.value)}>
          {topics.map((item) => (
            <option key={item.topic_id} value={item.topic_id}>
              {item.title}
            </option>
          ))}
        </select>
      </label>
      <Conversation key={topic.topic_id} topic={topic} />
    </details>
  )
}

function Conversation({ topic }: { topic: Topic }) {
  const { marker, validate, checking } = useContext(SessionMarker)
  const form = useRef<HTMLFormElement>(null)
  // Remove protected controls from keyboard and assistive access during checks.
  useLayoutEffect(() => {
    const element = form.current
    if (!element || !checking) return
    const focused = document.activeElement
    element.inert = true
    return () => {
      element.inert = false
      if (
        document.activeElement === document.body &&
        focused instanceof HTMLElement &&
        element.contains(focused)
      ) {
        focused.focus({ preventScroll: true })
      }
    }
  }, [checking])
  const sequence = useRef(0)
  useEffect(() => {
    // HttpOnly cookie replacement does not necessarily trigger a browser event.
    const poll = window.setInterval(() => {
      if (!document.hidden) void validate()
    }, 5000)
    return () => window.clearInterval(poll)
  }, [validate])
  const id = useRef('')
  const expiry = useRef<number | undefined>(undefined)
  const active = useRef<AbortController | null>(null)
  const input = useRef<HTMLTextAreaElement>(null)
  const log = useRef<HTMLDivElement>(null)
  const [scenario, setScenario] = useState('hint')
  const [draft, setDraft] = useState('')
  const [pending, setPending] = useState(false)
  const [turns, setTurns] = useState<Turn[]>([])
  const [target, setTarget] = useState<Topic | null>(null)
  const [error, setError] = useState('')
  const [retry, setRetry] = useState(false)

  const discard = useCallback(() => {
    window.clearTimeout(expiry.current)
    active.current?.abort()
    active.current = null
    if (id.current) {
      void fetch('/api/assistant', {
        method: 'PATCH',
        headers: { 'X-Conversation': id.current, 'X-Session-Marker': marker },
        keepalive: true,
      }).catch(() => {})
      id.current = ''
    }
  }, [marker])

  useLayoutEffect(() => discard, [discard])
  useEffect(() => {
    if (log.current) log.current.scrollTop = log.current.scrollHeight
  }, [turns])

  function clearConversation() {
    discard()
    setTurns([])
    setTarget(null)
    setDraft('')
    setPending(false)
    setRetry(false)
    setError('')
  }

  function reset() {
    clearConversation()
    input.current?.focus()
  }

  async function send(event: FormEvent) {
    event.preventDefault()
    if (active.current) return
    setRetry(false)
    input.current?.focus()
    if (!draft.trim() || draft.length > 2000) {
      setError(!draft.trim() ? 'Enter a question.' : 'Shorten your message to 2,000 characters.')
      return
    }
    const controller = new AbortController()
    active.current = controller
    setPending(true)
    setError('')
    setTarget(null)
    try {
      if (!id.current) {
        id.current = crypto.randomUUID()
        expiry.current = window.setTimeout(() => {
          clearConversation()
          setError('Conversation expired. Enter a new question.')
        }, 10 * 60_000)
      }
      const response = await fetch('/api/assistant', {
        method: 'POST',
        signal: controller.signal,
        headers: {
          'Content-Type': 'application/json',
          'X-Conversation': id.current,
          'X-Session-Marker': marker,
        },
        body: JSON.stringify({ message: draft, scenario, topic_id: topic.topic_id }),
      })
      if (controller.signal.aborted) return
      if (response.status === 401) {
        reset()
        window.location.reload()
        return
      }
      const data = await response.json().catch(() => null)
      if (controller.signal.aborted) return
      if (!(await validate()) || controller.signal.aborted) return
      if (response.status === 409) {
        setRetry(true)
        setError('Conversation busy or reset. Wait for the previous request before retrying.')
        return
      }
      if (!response.ok) {
        if (
          response.status === 503 &&
          ['Assistant disabled', 'Assistant not configured'].includes(data?.message)
        ) {
          setError('The assistant is turned off. You can still use diagnostic exercises.')
          return
        }
        if (response.status === 422) {
          setError('Please rephrase your question about Python or Lithuanian. Leave out any private data.')
          return
        }
        setRetry(response.status === 429 || response.status >= 500)
        setError(
          response.status === 429
            ? 'Too many requests. Wait before retrying.'
            : response.status === 504
              ? 'The assistant timed out. Try again later.'
              : response.status >= 500
                ? 'The assistant is unavailable. Try again later.'
                : 'Request rejected. Reload and check your topic.',
        )
        return
      }
      if (typeof data?.text !== 'string' || !data.text.trim()) {
        setError('The assistant returned an unreadable reply.')
        return
      }
      const turnId = ++sequence.current
      const next = data.recommendation
      if (typeof next?.topic_id === 'string' && isPathId(next.topic_id) && typeof next.title === 'string')
        setTarget(next)
      setTurns((previous) =>
        [...previous, { id: turnId, question: draft.trim(), reply: data.text, scenario }].slice(-5),
      )
      setDraft('')
    } catch {
      if (!controller.signal.aborted) {
        setError('Connection lost. The request may have been processed.')
        setRetry(true)
      }
    } finally {
      if (active.current === controller) {
        active.current = null
        setPending(false)
      }
    }
  }

  return (
    <form ref={form} onSubmit={send}>
      <label>
        What do you need?
        <select
          disabled={pending}
          value={scenario}
          onChange={(event) => {
            setScenario(event.target.value)
            setRetry(false)
            setError('')
          }}
        >
          <option value="hint">Give me a hint</option>
          <option value="mistake">Explain a mistake</option>
          <option value="concept">Explain a concept</option>
          <option value="next">What should I study next?</option>
        </select>
      </label>
      <div role="log" aria-label="Recent conversation" ref={log} tabIndex={turns.length ? 0 : undefined}>
        {turns.map((turn) => (
          <div key={turn.id}>
            <p>
              <strong>You · {turn.scenario}</strong>
              {turn.question}
            </p>
            <p>
              <strong>
                {turn.scenario === 'next' ? 'Assistant · recorded result' : 'Assistant · AI guidance'}
              </strong>
              {turn.reply}
            </p>
          </div>
        ))}
      </div>
      <div role="status">
        {pending ? (
          'Preparing a reply…'
        ) : target ? (
          <strong>Official recommendation · {target.title}</strong>
        ) : turns.length ? (
          'No current recommendation.'
        ) : (
          'New conversation'
        )}
      </div>
      <label>
        Your question
        <textarea
          rows={3}
          ref={input}
          readOnly={pending}
          value={draft}
          aria-describedby="question-limit"
          onChange={(event) => {
            setDraft(event.target.value)
            setError('')
            setRetry(false)
          }}
        />
      </label>
      <small id="question-limit">
        {draft.length} / 2000 · {topic.title}
      </small>
      {error && <p role="alert">{error}</p>}
      <div className="tutor-actions">
        <Button type="submit" variant="primary" disabled={pending}>
          {retry ? 'Retry' : 'Send'}
        </Button>
        <Button onClick={reset}>New conversation</Button>
      </div>
    </form>
  )
}
