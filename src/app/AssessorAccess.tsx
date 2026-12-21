import { flushSync } from 'react-dom'
import { channelName, coordinate, holdView, retired, retireViews } from './accessTransition'
import { useEffect, useState, type ReactNode } from 'react'
import { SessionMarker } from './sessionMarker'

type Login = { logout: () => void; marker: string; validate: () => Promise<boolean> }

export function AssessorAccess({ children }: { children: ReactNode }) {
  const [status, setStatus] = useState<'loading' | 'signed-out' | 'error' | 'logout-error' | Login>('loading')
  const [checking, setChecking] = useState(true)

  useEffect(() => {
    const channel = new BroadcastChannel(channelName)
    let release!: () => void
    const released = new Promise<void>((resolve) => {
      release = resolve
    })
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
      flushSync(() => setStatus(reason))
      release()
      // A replacement login must also discard cached diagnostic and catalog state.
      if (reload) window.location.reload()
      return false
    }

    function logout() {
      if (closed) return
      close()
      flushSync(() => setStatus('loading'))
      release()
      void coordinate(async () => {
        await retireViews()
        const response = await fetch('/api/auth/logout', {
          method: 'POST',
          redirect: 'manual',
          signal: AbortSignal.timeout(4000),
        })
        if (response.type !== 'opaqueredirect') throw Error('Sign-out failed')
        window.location.replace('/signed-out')
      }).catch(() => setStatus('logout-error'))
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
          await retireViews(current)
          if (closed) return false
          marker = current
          await holdView(marker, released)
          if (closed) return false
          setStatus({ marker, validate, logout })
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
      else if (marker && !closed) void validate()
    }
    channel.onmessage = ({ data }) => {
      if (retired(data, marker)) invalidate('signed-out')
    }
    const restore = (event: PageTransitionEvent) => {
      if (event.persisted) invalidate('signed-out', true)
    }
    const hide = () => {
      if (!closed) invalidate('signed-out')
    }
    void coordinate(async () => {
      await validate()
    }).catch(() => {
      if (!closed) invalidate('error')
    })
    window.addEventListener('pagehide', hide)
    document.addEventListener('visibilitychange', resume)
    window.addEventListener('focus', resume)
    window.addEventListener('pageshow', restore)
    return () => {
      close()
      release()
      window.removeEventListener('pagehide', hide)
      document.removeEventListener('visibilitychange', resume)
      window.removeEventListener('focus', resume)
      window.removeEventListener('pageshow', restore)
    }
  }, [])

  function login() {
    setStatus('loading')
    void coordinate(async () => {
      // A stale sign-in screen can belong to a tab whose sibling already signed in.
      const current = await fetch('/api/auth/session', {
        cache: 'no-store',
        signal: AbortSignal.timeout(4000),
      })
      if (current.ok) return window.location.assign('/courses')
      if (current.status !== 401) throw Error('Cannot confirm signed-out state')
      await retireViews()
      window.location.assign('/api/auth/login')
    }).catch(() => setStatus('error'))
  }

  if (typeof status === 'object')
    return <SessionMarker.Provider value={{ ...status, checking }}>{children}</SessionMarker.Provider>

  return (
    <main>
      <h1>Assessor access</h1>
      {status === 'loading' && <p>Checking your session…</p>}
      {status === 'signed-out' && (
        <a
          href="/api/auth/login"
          onClick={(event) => {
            event.preventDefault()
            login()
          }}
        >
          Sign in
        </a>
      )}
      {status === 'error' && (
        <p role="alert">Cannot confirm access. Close other learning tabs and reload to try again.</p>
      )}
      {status === 'logout-error' && (
        <p role="alert">
          Sign-out could not be confirmed. Close other learning tabs, reload and retry sign-out before sharing
          this browser.
        </p>
      )}
    </main>
  )
}
