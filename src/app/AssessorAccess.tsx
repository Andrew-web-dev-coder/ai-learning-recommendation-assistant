import { useEffect, useState, type ReactNode } from 'react'
import { SessionMarker } from './sessionMarker'

type Login = { marker: string; validate: () => Promise<boolean> }

export function AssessorAccess({ children }: { children: ReactNode }) {
  const [status, setStatus] = useState<'loading' | 'signed-out' | 'error' | Login>('loading')
  const [checking, setChecking] = useState(true)

  useEffect(() => {
    const channel = new BroadcastChannel('assessor-access')
    let marker = ''
    let closed = false
    let expiry: number | undefined
    let request: AbortController | undefined
    let latest: Promise<boolean>

    function close() {
      closed = true
      request?.abort()
      window.clearTimeout(expiry)
      channel.close()
    }

    function invalidate(reason: 'signed-out' | 'error', reload = false) {
      close()
      setStatus(reason)
      // A replacement login must also discard cached diagnostic and catalog state.
      if (reload) window.location.reload()
      return false
    }

    async function check(controller: AbortController) {
      const started = performance.now()
      try {
        const response = await fetch('/api/auth/session', {
          cache: 'no-store',
          signal: AbortSignal.any([controller.signal, AbortSignal.timeout(4000)]),
        })
        if (closed) return false
        if (controller.signal.aborted) return latest
        if (!response.ok) return invalidate(response.status === 401 ? 'signed-out' : 'error')
        const current = response.headers.get('X-Session-Marker')
        const remaining =
          Number(response.headers.get('X-Session-Remaining-Ms')) - (performance.now() - started)
        if (!current || !Number.isFinite(remaining) || remaining <= 0) return invalidate('signed-out')
        if (marker && marker !== current) return invalidate('signed-out', true)
        window.clearTimeout(expiry)
        expiry = window.setTimeout(() => invalidate('signed-out'), remaining)
        if (!marker) {
          marker = current
          setStatus({ marker, validate })
          channel.postMessage({ marker })
        }
        setChecking(document.hidden)
        return true
      } catch {
        if (closed) return false
        if (controller.signal.aborted) return latest
        return invalidate('error')
      }
    }

    function validate(): Promise<boolean> {
      if (closed) return Promise.resolve(false)
      setChecking(true)
      request?.abort()
      request = new AbortController()
      latest = check(request)
      return latest
    }

    function resume() {
      if (document.hidden) setChecking(true)
      else if (marker) void validate()
    }
    channel.onmessage = ({ data }) => {
      if (data === 'logout') invalidate('signed-out')
      else if (data?.marker !== marker) void validate()
    }
    const restore = (event: PageTransitionEvent) => {
      if (event.persisted) invalidate('signed-out', true)
    }
    void validate()
    document.addEventListener('visibilitychange', resume)
    window.addEventListener('focus', resume)
    window.addEventListener('pageshow', restore)
    return () => {
      close()
      document.removeEventListener('visibilitychange', resume)
      window.removeEventListener('focus', resume)
      window.removeEventListener('pageshow', restore)
    }
  }, [])

  if (typeof status === 'object')
    return <SessionMarker.Provider value={{ ...status, checking }}>{children}</SessionMarker.Provider>

  return (
    <main>
      <h1>Assessor access</h1>
      {status === 'loading' && <p>Checking your session…</p>}
      {status === 'signed-out' && <a href="/api/auth/login">Sign in</a>}
      {status === 'error' && <p role="alert">Sign-in service unavailable. Reload to try again.</p>}
    </main>
  )
}
