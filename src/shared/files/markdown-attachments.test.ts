import { effectScope, markRaw, ref } from 'vue'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

const zoomAttach = vi.fn()
const zoomDetach = vi.fn()
const mediumZoomFactory = vi.fn(() => ({
  attach: zoomAttach,
  detach: zoomDetach,
}))

const mockBlob = vi.fn()
const mockAttachmentBlob = vi.fn()
const mockDownloadBlob = vi.fn()
const mockDownloadFile = vi.fn()
const mockNotify = vi.fn()

vi.mock('medium-zoom', () => ({
  default: mediumZoomFactory,
}))

vi.mock('../../features/file/api', () => ({
  fileApi: {
    blob: mockBlob,
    attachmentBlob: mockAttachmentBlob,
  },
  downloadBlob: mockDownloadBlob,
  downloadFile: mockDownloadFile,
}))

vi.mock('../api/http', () => ({
  getApiErrorMessage: () => 'mock-error',
}))

vi.mock('../notifications/notifications', () => ({
  notify: mockNotify,
}))

vi.mock('./resources', async () => {
  const { ref: vueRef } = await import('vue')
  return {
    resourceGeneration: vueRef(0),
    createResourceUrl: (blob: Blob) => `blob:test/${blob.type}`,
    releaseResourceUrl: vi.fn(),
  }
})

class FakeNode {
  tagName: string
  dataset: Record<string, string | undefined> = {}
  className = ''
  textContent = ''
  src = ''
  alt = ''
  children: FakeNode[] = []
  parent: FakeNode | null = null

  constructor(tagName: string) {
    this.tagName = tagName.toUpperCase()
  }

  get classList() {
    return {
      contains: (name: string) => this.className.split(/\s+/).includes(name),
    }
  }

  append(...nodes: FakeNode[]) {
    for (const node of nodes) {
      node.parent = this
      this.children.push(node)
    }
  }

  contains(target: FakeNode | null): boolean {
    if (!target) return false
    if (target === this) return true
    return this.children.some((child) => child.contains(target))
  }

  closest(selector: string): FakeNode | null {
    if (selector === 'a[data-file-id]' && this.tagName === 'A' && this.dataset.fileId) {
      return this
    }
    return this.parent ? this.parent.closest(selector) : null
  }

  querySelectorAll(selector: string): FakeNode[] {
    const out: FakeNode[] = []
    const visit = (node: FakeNode) => {
      for (const child of node.children) {
        if (child.matches(selector)) out.push(child)
        visit(child)
      }
    }
    visit(this)
    return out
  }

  matches(selector: string): boolean {
    if (selector === 'a[data-file-image]') {
      return this.tagName === 'A' && this.dataset.fileImage !== undefined
    }
    if (selector === 'a[data-file-image]:not([data-attachment-state])') {
      return (
        this.tagName === 'A' &&
        this.dataset.fileImage !== undefined &&
        this.dataset.attachmentState === undefined
      )
    }
    return false
  }
}

describe('useMarkdownAttachments', () => {
  const windowOpen = vi.fn()

  beforeEach(() => {
    vi.clearAllMocks()
    vi.stubGlobal('Element', FakeNode)
    vi.stubGlobal('MutationObserver', class {
      observe() {}
      disconnect() {}
    })
    vi.stubGlobal('document', {
      createElement: (tag: string) => new FakeNode(tag),
    })
    vi.stubGlobal('window', {
      open: windowOpen,
      location: { href: 'http://localhost/' },
    })
  })

  afterEach(() => {
    vi.unstubAllGlobals()
  })

  it('attaches zoom inline on loaded image and never calls window.open on click', async () => {
    mockBlob.mockResolvedValue(new Blob(['png'], { type: 'image/png' }))
    const { useMarkdownAttachments } = await import('./markdown-attachments')

    const container = markRaw(new FakeNode('DIV'))
    const anchor = markRaw(new FakeNode('A'))
    anchor.dataset.fileId = '11111111-1111-4111-8111-111111111111'
    anchor.dataset.fileImage = 'true'
    anchor.dataset.fileName = 'diagram.png'
    container.append(anchor)

    const root = ref(container as unknown as HTMLElement)
    const scope = effectScope()
    const api = scope.run(() => useMarkdownAttachments(root))!

    api.hydrate()
    await vi.waitFor(() => {
      expect(anchor.dataset.attachmentState).toBe('loaded')
    })
    expect(anchor.children).toHaveLength(1)
    const img = anchor.children[0]!
    expect(img.tagName).toBe('IMG')
    expect(img.src).toBe('blob:test/image/png')
    expect(mediumZoomFactory).toHaveBeenCalledWith({ background: '#00000073' })
    expect(zoomAttach).toHaveBeenCalledWith(img)

    const preventDefault = vi.fn()
    await api.handleClick({
      target: img as unknown as Element,
      preventDefault,
    } as unknown as MouseEvent)

    expect(preventDefault).toHaveBeenCalledTimes(1)
    expect(windowOpen).not.toHaveBeenCalled()
    expect(mockDownloadFile).not.toHaveBeenCalled()
    expect(mockDownloadBlob).not.toHaveBeenCalled()

    scope.stop()
    expect(zoomDetach).toHaveBeenCalledTimes(1)
  })

  it('still downloads non-image file attachments without opening a popup', async () => {
    mockDownloadFile.mockResolvedValue(undefined)
    const { useMarkdownAttachments } = await import('./markdown-attachments')

    const container = markRaw(new FakeNode('DIV'))
    const anchor = markRaw(new FakeNode('A'))
    anchor.dataset.fileId = '22222222-2222-4222-8222-222222222222'
    anchor.dataset.fileName = 'notes.txt'
    container.append(anchor)

    const root = ref(container as unknown as HTMLElement)
    const scope = effectScope()
    const api = scope.run(() => useMarkdownAttachments(root))!

    const preventDefault = vi.fn()
    await api.handleClick({
      target: anchor as unknown as Element,
      preventDefault,
    } as unknown as MouseEvent)

    expect(preventDefault).toHaveBeenCalledTimes(1)
    expect(windowOpen).not.toHaveBeenCalled()
    expect(mockDownloadFile).toHaveBeenCalledWith(
      '22222222-2222-4222-8222-222222222222',
      'notes.txt',
      'assets',
    )

    scope.stop()
  })
})
