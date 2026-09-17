import DOMPurify from 'dompurify'
import { apiBaseUrl } from '../api/http'

/** Recognize only our backend UUID endpoints; never forward credentials to arbitrary links. */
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
      /^\/files\/([0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12})\/(?:raw|download-url)$/i.exec(
        path,
      )?.[1] ?? null
    )
  } catch {
    return null
  }
}
export function sanitizedResourceHtml(html: string): string {
  const template = document.createElement('template')
  template.innerHTML = DOMPurify.sanitize(html)
  for (const img of template.content.querySelectorAll('img')) {
    const src = img.getAttribute('src') || ''
    const id = assetId(src)
    const link = document.createElement('a')
    link.textContent = img.getAttribute('alt') || 'Attachment'
    if (id) {
      link.href = '#'
      link.dataset.fileId = id
      link.dataset.fileImage = 'true'
      link.dataset.fileName = img.getAttribute('alt') || id
    } else {
      // External/active images remain links, never executable inline document content.
      link.href = src
      link.rel = 'noopener noreferrer'
      link.target = '_blank'
    }
    img.replaceWith(link)
  }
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
  return DOMPurify.sanitize(template.innerHTML)
}
