import { afterEach, describe, expect, it } from 'vitest'
import {
  IMPORT_MAX_BYTES,
  firstHttpsUrl,
  importHostById,
  importHosts,
} from './import-hosts'

describe('import host adapters', () => {
  it('registry: only CORS-capable pixeldrain browser-uploads; others paste', () => {
    expect(importHosts[0].id).toBe('paste')
    expect(importHosts[0].browserUpload).toBe(false)
    const browser = importHosts
      .filter((host) => host.browserUpload)
      .map((host) => host.id)
    // file.io / tmpfile.link uploads answer without Access-Control-Allow-Origin
    // (verified by probe), so they stay paste-only.
    expect(browser).toEqual(['pixeldrain'])
    // Manual-only hosts must explain why.
    for (const id of ['see', '0x0', 'fileio', 'tmpfile'] as const)
      expect(importHostById(id).noteKey, id).toBeTruthy()
    expect(importHostById('pixeldrain').upload).toBeTypeOf('function')
  })

  it('firstHttpsUrl finds the first https link in nested host payloads', () => {
    expect(firstHttpsUrl({ data: { id: 'x', url: 'https://d.tmpfile.link/a' } })).toBe(
      'https://d.tmpfile.link/a',
    )
    expect(
      firstHttpsUrl({ link: 'https://file.io/abc', nested: { deeper: ['https://x/y'] } }),
    ).toBe('https://file.io/abc')
    expect(firstHttpsUrl({ items: [{ ok: false }, { file: 'https://ok/1' }] })).toBe(
      'https://ok/1',
    )
    expect(firstHttpsUrl({ status: 404, note: 'expired' })).toBeNull()
    expect(firstHttpsUrl('https://plain.string/ok')).toBe('https://plain.string/ok')
    expect(firstHttpsUrl('http://insecure')).toBeNull()
    expect(firstHttpsUrl(null)).toBeNull()
  })

  it('size guard matches the backend 200 MiB import limit', () => {
    expect(IMPORT_MAX_BYTES).toBe(200 * 1024 * 1024)
  })

  it('pixeldrain adapter builds share links from returned ids', async () => {
    const host = importHostById('pixeldrain')
    // XHR path is exercised end-to-end in the smoke; here verify link building
    // via the documented {id} contract by stubbing xhrSend through fetch-less path.
    const opened = withXhrStub('{"id":"abc123"}')
    const link = await host.upload!(
      new File(['x'], 'a.zip', { type: 'application/zip' }),
      () => undefined,
    )
    expect(link).toBe('https://pixeldrain.com/u/abc123')
    expect(opened.method).toBe('PUT')
    expect(opened.url).toContain('https://api.pixeldrain.com/file?name=a.zip')
  })

})

/** Minimal XMLHttpRequest stub enough for the adapters' happy path. */
type XhrCalls = { method: string; url: string }
function withXhrStub(responseText: string): XhrCalls {
  const opened: XhrCalls = { method: '', url: '' }
  const previous = globalThis.XMLHttpRequest
   
  class Stub {
    upload = { onprogress: null as null | ((event: unknown) => void) }
    onload: (() => void) | null = null
    onerror: (() => void) | null = null
    onabort: (() => void) | null = null
    status = 200
    responseText = responseText
    open(method: string, url: string) {
      opened.method = method
      opened.url = url
    }
    setRequestHeader() {}
    send() {
      this.onload?.()
    }
  }
  globalThis.XMLHttpRequest = Stub as unknown as typeof XMLHttpRequest
  const restore = () => {
    globalThis.XMLHttpRequest = previous
  }
  openedRestore = restore
  return opened
}
let openedRestore: () => void = () => undefined
afterEach(() => openedRestore())
