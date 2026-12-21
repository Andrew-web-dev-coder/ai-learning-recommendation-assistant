// Serialize admission and sign-out. The shared lock is held for the lifetime of
// the protected UI. No credentials or conversation data go into coordination.
const prefix = 'assessor-view:'
export const channelName = 'assessor-access'

export async function coordinate(action: () => Promise<void>) {
  await navigator.locks.request('assessor-transition', { signal: AbortSignal.timeout(8000) }, action)
}

// Called only inside coordinate. Existing views of the same login keep their drafts.
export async function retireViews(keep?: string) {
  const { held } = await navigator.locks.query()
  if (!held) throw Error('Cannot confirm active views')
  const names = new Set(
    held
      .map((lock) => lock.name)
      .filter((name): name is string => !!name && name.startsWith(prefix) && name !== prefix + keep),
  )
  if (!names.size) return
  const channel = new BroadcastChannel(channelName)
  channel.postMessage({ retire: [...names] })
  channel.close()
  // A notification alone is not proof of unmount. An unresponsive tab blocks
  // admission until the timeout, which keeps protected UI unmounted.
  const signal = AbortSignal.timeout(4000)
  await Promise.all([...names].map((name) => navigator.locks.request(name, { signal }, () => {})))
}

export function retired(data: unknown, marker: string) {
  return (
    typeof data === 'object' &&
    data !== null &&
    'retire' in data &&
    Array.isArray(data.retire) &&
    data.retire.includes(prefix + marker)
  )
}

export function holdView(marker: string, released: Promise<void>) {
  return new Promise<void>((resolve, reject) => {
    void navigator.locks
      .request(prefix + marker, { mode: 'shared' }, () => {
        resolve()
        return released
      })
      .catch(reject)
  })
}
