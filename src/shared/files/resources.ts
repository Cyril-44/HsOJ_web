import { ref } from 'vue'
import { sameAuthSession } from '../auth/token'

export const resourceGeneration = ref(0)
const urls = new Set<string>()
const controllers = new Set<AbortController>()
export function createResourceUrl(blob: Blob) {
  const url = URL.createObjectURL(blob)
  urls.add(url)
  return url
}
export function releaseResourceUrl(url: string) {
  URL.revokeObjectURL(url)
  urls.delete(url)
}
export function registerFileRequest(controller: AbortController) {
  controllers.add(controller)
  return () => controllers.delete(controller)
}
export function clearFileResources() {
  resourceGeneration.value++
  for (const controller of controllers) controller.abort()
  controllers.clear()
  for (const url of urls) URL.revokeObjectURL(url)
  urls.clear()
}
if (typeof window !== 'undefined') {
  window.addEventListener('storage', (event) => {
    if (event.key === null || (event.key === 'oj.accessToken' && !sameAuthSession(event.oldValue, event.newValue)))
      clearFileResources()
  })
}
