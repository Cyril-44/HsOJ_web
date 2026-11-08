import { allowLocal, remotes } from './hsoj-pdf-runtime.mjs'

const timeoutMs = 15_000

function reportError() {
  try {
    window.parent.document.dispatchEvent(
      new CustomEvent('hsojpdferror', { detail: { source: window } }),
    )
  } catch {
    // The parent may be unavailable or cross-origin during teardown.
  }
}

function loadRemoteCore(remote) {
  return new Promise((resolve, reject) => {
    const script = document.createElement('script')
    let timer
    const finish = (error) => {
      window.clearTimeout(timer)
      script.onload = null
      script.onerror = null
      if (error) {
        script.remove()
        reject(error)
      } else if (!window.pdfjsLib) {
        reject(new Error('PDF.js core did not initialize'))
      } else {
        resolve()
      }
    }
    script.type = 'module'
    script.src = remote.core
    script.integrity = remote.coreIntegrity
    script.crossOrigin = 'anonymous'
    script.referrerPolicy = 'no-referrer'
    script.onload = () => finish()
    script.onerror = () => finish(new Error('PDF.js core failed to load'))
    timer = window.setTimeout(
      () => finish(new Error('PDF.js core loading timed out')),
      timeoutMs,
    )
    document.head.append(script)
  })
}

async function loadRemoteWorker(remote) {
  const response = await fetch(remote.worker, {
    integrity: remote.workerIntegrity,
    credentials: 'omit',
    referrerPolicy: 'no-referrer',
    signal: AbortSignal.timeout(timeoutMs),
  })
  if (!response.ok) throw new Error('PDF.js worker failed to load')
  const workerUrl = URL.createObjectURL(
    new Blob([await response.arrayBuffer()], { type: 'text/javascript' }),
  )
  window.hsojPdfWorker = workerUrl
  window.pdfjsLib.GlobalWorkerOptions.workerSrc = workerUrl
  window.addEventListener(
    'pagehide',
    () => URL.revokeObjectURL(workerUrl),
    { once: true },
  )
}

try {
  const requested = new URLSearchParams(window.location.search).get('cdn')
  const remote =
    !allowLocal && requested && Object.hasOwn(remotes, requested)
      ? remotes[requested]
      : undefined
  if (!allowLocal && !remote) throw new Error('No allowed PDF.js provider')

  if (remote) {
    await loadRemoteCore(remote)
    await loadRemoteWorker(remote)
  } else {
    await import('../build/pdf.mjs')
  }
  await import('./viewer.mjs')
} catch {
  reportError()
}
