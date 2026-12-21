import { SessionMarker } from './sessionMarker'
import { useEffect, useState, type ReactNode } from 'react'

export function AssessorAccess({ children }: { children: ReactNode }) {
  const [marker, setMarker] = useState('')
  const [status, setStatus] = useState<'loading' | 'signed-in' | 'signed-out' | 'error'>('loading')

  useEffect(() => {
    const controller = new AbortController()
    let initial: string | undefined
    const check = () =>
      fetch('/api/auth/session', { signal: controller.signal })
        .then((response) => {
          if (controller.signal.aborted) return
          const current = response.headers.get('X-Session-Marker') ?? ''
          if (initial !== undefined && current !== initial) {
            window.location.reload()
            return
          }
          initial = current
          setMarker(current)
          setStatus(response.ok ? 'signed-in' : response.status === 401 ? 'signed-out' : 'error')
        })
        .catch(() => {
          if (!controller.signal.aborted) setStatus('error')
        })
    void check()
    const refresh = () => {
      if (initial && !document.hidden) void check()
    }
    document.addEventListener('visibilitychange', refresh)
    const channel = new BroadcastChannel('assessor-access')
    channel.onmessage = () => setStatus('signed-out')
    const checkRestoredPage = (event: PageTransitionEvent) => {
      if (event.persisted) window.location.reload()
    }
    window.addEventListener('pageshow', checkRestoredPage)
    return () => {
      channel.close()
      document.removeEventListener('visibilitychange', refresh)
      controller.abort()
      window.removeEventListener('pageshow', checkRestoredPage)
    }
  }, [])

  if (status === 'signed-in')
    return <SessionMarker.Provider value={marker}>{children}</SessionMarker.Provider>

  return (
    <main>
      <h1>Assessor access</h1>
      {status === 'loading' && <p>Checking your session…</p>}
      {status === 'signed-out' && <a href="/api/auth/login">Sign in</a>}
      {status === 'error' && <p role="alert">Sign-in service unavailable. Reload to try again.</p>}
    </main>
  )
}
