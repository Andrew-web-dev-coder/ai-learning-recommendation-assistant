import { useEffect, useState, type ReactNode } from 'react'

export function AssessorAccess({ children }: { children: ReactNode }) {
  const [status, setStatus] = useState<'loading' | 'signed-in' | 'signed-out' | 'error'>('loading')

  useEffect(() => {
    const controller = new AbortController()
    fetch('/api/auth/session', { signal: controller.signal })
      .then((response) =>
        setStatus(response.ok ? 'signed-in' : response.status === 401 ? 'signed-out' : 'error'),
      )
      .catch(() => {
        if (!controller.signal.aborted) setStatus('error')
      })
    const checkRestoredPage = (event: PageTransitionEvent) => {
      if (event.persisted) window.location.reload()
    }
    window.addEventListener('pageshow', checkRestoredPage)
    return () => {
      controller.abort()
      window.removeEventListener('pageshow', checkRestoredPage)
    }
  }, [])

  if (status === 'signed-in') return children

  return (
    <main>
      <h1>Assessor access</h1>
      {status === 'loading' && <p>Checking your session…</p>}
      {status === 'signed-out' && <a href="/api/auth/login">Sign in</a>}
      {status === 'error' && <p role="alert">Sign-in service unavailable. Reload to try again.</p>}
    </main>
  )
}
