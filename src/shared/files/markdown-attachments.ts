import { nextTick, onScopeDispose, toValue, watch, type MaybeRefOrGetter, type Ref } from 'vue'
import { downloadBlob, downloadFile, fileApi } from '../../features/file/api'
import { getApiErrorMessage } from '../api/http'
import { notify } from '../notifications/notifications'
import {
  createResourceUrl,
  releaseResourceUrl,
  resourceGeneration,
} from './resources'
import { isSafeRasterImageType } from './markdown-assets'
import type { AttachmentScope } from './attachment-scope'

type AttachmentResource = { type: 'image'; url: string } | { type: 'file' }

/**
 * Shared authenticated lifecycle for sanitized Markdown attachments.
 * DOMPurify has already replaced internal resources with inert anchors; this
 * composable hydrates only those anchors with safe, owned blob object URLs.
 */
export function useMarkdownAttachments(root: Ref<HTMLElement | null>, scope?: MaybeRefOrGetter<AttachmentScope | undefined>) {
  let generation = 0
  let lastHtml = ''
  let disposed = false
  let observer: MutationObserver | undefined
  let hydrationScheduled = false
  let hydrationToken = 0
  const objectUrls = new Map<string, string>()
  const attachmentTypes = new Map<string, AttachmentResource['type']>()
  const loads = new Map<string, Promise<AttachmentResource>>()
  const notifiedErrors = new Set<string>()

  function resetLinks() {
    root.value
      ?.querySelectorAll<HTMLAnchorElement>('a[data-file-image]')
      .forEach((link) => {
        link.textContent = link.dataset.fileName || link.dataset.fileId || ''
        delete link.dataset.attachmentState
        delete link.dataset.resourceUrl
      })
  }

  function releaseOwnedUrls() {
    for (const url of objectUrls.values()) releaseResourceUrl(url)
    objectUrls.clear()
    attachmentTypes.clear()
    loads.clear()
    notifiedErrors.clear()
  }

  function invalidate() {
    generation++
    releaseOwnedUrls()
    resetLinks()
    scheduleHydration()
  }

  function sync(nextHtml: string) {
    if (disposed) return
    if (nextHtml === lastHtml) {
      scheduleHydration()
      return
    }
    lastHtml = nextHtml
    // Source edits replace the sanitized DOM, but unchanged attachment UUIDs
    // still own the same immutable blobs. Hydration reconciles that DOM after
    // Vue's next tick instead of invalidating every authenticated resource.
    scheduleHydration()
  }

  function scheduleHydration() {
    if (disposed || hydrationScheduled) return
    hydrationScheduled = true
    const token = ++hydrationToken
    void nextTick().then(() => {
      hydrationScheduled = false
      if (!disposed && token === hydrationToken) hydrate()
    })
  }

  async function load(id: string): Promise<AttachmentResource> {
    const existing = objectUrls.get(id)
    if (existing) return { type: 'image', url: existing }
    if (attachmentTypes.get(id) === 'file') return { type: 'file' }
    const pending = loads.get(id)
    if (pending) return pending

    const fetchGeneration = generation
    const currentScope = toValue(scope)
    const request = (currentScope
      ? fileApi.attachmentBlob(id, currentScope)
      : fileApi.blob(id, 'assets'))
      .then((blob): AttachmentResource => {
        if (
          disposed ||
          fetchGeneration !== generation ||
          loads.get(id) !== request
        )
          throw new Error('Markdown attachment generation changed')
        if (!isSafeRasterImageType(blob.type)) {
          attachmentTypes.set(id, 'file')
          return { type: 'file' }
        }
        const url = createResourceUrl(blob)
        objectUrls.set(id, url)
        attachmentTypes.set(id, 'image')
        return { type: 'image', url }
      })
      .finally(() => {
        if (loads.get(id) === request) loads.delete(id)
      })
    loads.set(id, request)
    return request
  }

  function attachImage(link: HTMLAnchorElement, id: string, url: string) {
    const image = document.createElement('img')
    image.alt = link.dataset.fileName || id
    image.src = url
    link.textContent = ''
    link.dataset.attachmentState = 'loaded'
    link.dataset.resourceUrl = url
    link.append(image)
  }

  function markFile(link: HTMLAnchorElement) {
    link.dataset.attachmentState = 'file'
    link.textContent = link.dataset.fileName || link.dataset.fileId || ''
  }

  function markError(
    link: HTMLAnchorElement,
    id: string,
    fetchGeneration: number,
    error: unknown,
  ) {
    if (
      disposed ||
      fetchGeneration !== generation ||
      link.dataset.fileId !== id ||
      !root.value?.contains(link)
    )
      return
    link.textContent = link.dataset.fileName || id
    link.dataset.attachmentState = 'failed'
    const key = `${fetchGeneration}:${id}`
    if (notifiedErrors.has(key)) return
    notifiedErrors.add(key)
    notify(getApiErrorMessage(error), 'error')
  }

  function hydrate() {
    const container = root.value
    if (!container || disposed) return
    const referencedIds = new Set<string>()
    for (const link of container.querySelectorAll<HTMLAnchorElement>(
      'a[data-file-image]',
    )) {
      const id = link.dataset.fileId
      if (id) referencedIds.add(id)
    }
    for (const id of [
      ...objectUrls.keys(),
      ...attachmentTypes.keys(),
      ...loads.keys(),
    ]) {
      if (referencedIds.has(id)) continue
      const url = objectUrls.get(id)
      if (url !== undefined) releaseResourceUrl(url)
      objectUrls.delete(id)
      attachmentTypes.delete(id)
      loads.delete(id)
      notifiedErrors.delete(`${generation}:${id}`)
    }
    for (const link of container.querySelectorAll<HTMLAnchorElement>(
      'a[data-file-image]:not([data-attachment-state])',
    )) {
      const id = link.dataset.fileId
      if (!id) continue
      if (!link.dataset.fileName) link.dataset.fileName = id
      link.dataset.attachmentState = 'loading'
      const fetchGeneration = generation
      load(id).then(
        (resource) => {
          if (disposed || fetchGeneration !== generation) return
          if (!root.value?.contains(link)) return
          if (link.dataset.fileId !== id) return
          if (resource.type === 'image') {
            attachImage(link, id, resource.url)
          } else {
            markFile(link)
          }
        },
        (error) => markError(link, id, fetchGeneration, error),
      )
    }
  }

  function openOwnedWindow(url: string) {
    const opened = window.open(url, '_blank')
    // Keep a handle for failure cleanup while still severing the opener link.
    if (opened) opened.opener = null
    return opened
  }

  function openBlankWindow() {
    return openOwnedWindow('about:blank')
  }

  async function handleClick(event: MouseEvent) {
    const target = event.target
    if (!(target instanceof Element)) return
    const link = target.closest<HTMLAnchorElement>('a[data-file-id]')
    if (!link || !root.value?.contains(link)) return
    event.preventDefault()

    const id = link.dataset.fileId!
    const name = link.dataset.fileName || id
    if (link.dataset.fileImage !== 'true') {
      try {
        if (scope && toValue(scope))
          await downloadBlob(await fileApi.attachmentBlob(id, toValue(scope)!), name)
        else await downloadFile(id, name, 'assets')
      } catch (error) {
        notify(getApiErrorMessage(error), 'error')
      }
      return
    }

    const existing = objectUrls.get(id)
    if (existing) {
      openOwnedWindow(existing)
      return
    }

    // Popup permission is tied to this click, so create the empty tab before await.
    const tab = openBlankWindow()
    try {
      const resource = await load(id)
      if (resource.type === 'file') {
        tab?.close()
        if (scope && toValue(scope))
          await downloadBlob(await fileApi.attachmentBlob(id, toValue(scope)!), name)
        else await downloadFile(id, name, 'assets')
        return
      }
      if (tab?.closed) return
      tab!.location.href = resource.url
    } catch (error) {
      tab?.close()
      notify(getApiErrorMessage(error), 'error')
    }
  }

  watch(
    root,
    (element, previous, onCleanup) => {
      observer?.disconnect()
      observer = undefined
      // A conditional preview unmount has no attachment DOM left to own URLs.
      if (!element) {
        releaseOwnedUrls()
        return
      }
      observer = new MutationObserver(() => scheduleHydration())
      observer.observe(element, { childList: true, subtree: true })
      onCleanup(() => observer?.disconnect())
      scheduleHydration()
    },
    { flush: 'post', immediate: true },
  )
  watch(
    resourceGeneration,
    () => {
      // A new account session must not reuse or attach the previous blob.
      invalidate()
    },
    { flush: 'sync' },
  )
  if (scope)
    watch(() => toValue(scope), invalidate, { deep: true, flush: 'sync' })
  onScopeDispose(() => {
    disposed = true
    generation++
    hydrationToken++
    observer?.disconnect()
    releaseOwnedUrls()
  })

  return { sync, hydrate, handleClick }
}
