import DOMPurify from 'dompurify'
import { apiBaseUrl } from '../api/http'

/** Recognize canonical asset refs and scoped attachment URIs, never arbitrary URLs. */
export function assetId(source: string): string | null {
  try {
    const url = new URL(source, window.location.origin)
    const base = new URL(apiBaseUrl, window.location.origin)
    if (url.origin !== base.origin && url.origin !== window.location.origin)
      return null
    if (url.search || url.hash) return null
    const prefix = base.pathname.replace(/\/$/, '')
    const path =
      prefix && url.pathname.startsWith(`${prefix}/`)
        ? url.pathname.slice(prefix.length)
        : url.pathname
    return (
      /^\/assets\/([0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12})$/i.exec(
        path,
      )?.[1] ?? null
    )
  } catch {
    return null
  }
}

const safeRasterImageTypes = new Set([
  'image/png',
  'image/jpeg',
  'image/gif',
  'image/webp',
  'image/avif',
  'image/bmp',
])

/** Only passive raster formats may be inlined from authenticated file blobs. */
export function isSafeRasterImageType(contentType: string | undefined) {
  if (!contentType) return false
  return safeRasterImageTypes.has(
    contentType.trim().toLowerCase().split(';')[0]!,
  )
}

/** Escape a filename for Markdown link text without changing the UUID target. */
export function markdownAttachmentLabel(label: string, fallback: string) {
  const safe = label
    .replace(/[\u0000-\u001f\u007f]/g, ' ')
    .replace(/([\\[\]])/g, '\\$1')
    .trim()
  return safe || fallback
}

export function sanitizedResourceHtml(html: string): string {
  const template = document.createElement('template')
  const sanitizeOptions = { ADD_ATTR: ['referrerpolicy'] }
  template.innerHTML = DOMPurify.sanitize(html, sanitizeOptions)

  // These attributes drive authenticated attachment hydration. Clear every
  // occurrence from untrusted source HTML before creating trusted placeholders.
  for (const element of template.content.querySelectorAll('*')) {
    for (const attribute of [...element.attributes]) {
      const name = attribute.name.toLowerCase()
      if (
        name.startsWith('data-file-') ||
        name === 'data-attachment-state' ||
        name === 'data-resource-url'
      ) {
        element.removeAttribute(attribute.name)
      }
    }
  }

  // Normalize original links first. The image pass below creates internal
  // placeholders with href="#", which deliberately must not be interpreted as
  // their original source URL by this loop.
  for (const link of template.content.querySelectorAll<HTMLAnchorElement>(
    'a[href]',
  )) {
    const id = assetId(link.getAttribute('href') || '')
    if (id) {
      link.dataset.fileId = id
      link.dataset.fileName = link.textContent || id
      link.href = '#'
    }
  }

  for (const img of template.content.querySelectorAll('img')) {
    const src = img.getAttribute('src') || ''
    if (!src.trim()) {
      img.replaceWith(document.createTextNode(img.getAttribute('alt') || 'Attachment'))
      continue
    }
    const id = assetId(src)
    const link = document.createElement('a')
    link.textContent = img.getAttribute('alt') || 'Attachment'
    if (id) {
      link.href = '#'
      link.dataset.fileId = id
      link.dataset.fileImage = 'true'
      link.dataset.fileName = img.getAttribute('alt') || id
    } else {
      // Markdown images may load passive HTTP(S) resources. Resolve and pin
      // the URL here; DOMPurify still owns the final attribute/tag filtering.
      let externalUrl: URL | null = null
      try {
        const candidate = new URL(src, window.location.href)
        if (candidate.protocol === 'http:' || candidate.protocol === 'https:')
          externalUrl = candidate
      } catch {
        // Invalid and active schemes are omitted below.
      }
      if (externalUrl) {
        const safeImage = document.createElement('img')
        const alt = img.getAttribute('alt')
        const title = img.getAttribute('title')
        if (alt !== null) safeImage.setAttribute('alt', alt)
        if (title !== null) safeImage.setAttribute('title', title)
        safeImage.setAttribute('src', externalUrl.href)
        safeImage.setAttribute('referrerpolicy', 'no-referrer')
        img.replaceWith(safeImage)
        continue
      }
      link.textContent = img.getAttribute('alt') || 'Attachment'
    }
    img.replaceWith(link)
  }
  return DOMPurify.sanitize(template.innerHTML, sanitizeOptions)
}
