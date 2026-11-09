import { ref } from 'vue'
import { fileApi } from './api'
import {
  createResourceUrl,
  releaseResourceUrl,
  resourceGeneration,
} from '../../shared/files/resources'

const currentBackgroundUrl = ref<string | null>(null)
let requestSequence = 0

function storageKey(userId: string) {
  return `oj.personalBackground.${userId}`
}

function clearCurrent() {
  requestSequence++
  if (currentBackgroundUrl.value) releaseResourceUrl(currentBackgroundUrl.value)
  currentBackgroundUrl.value = null
}

export function usePersonalBackground() {
  return currentBackgroundUrl
}

export function getPersonalBackgroundFileId(userId: string) {
  try {
    return localStorage.getItem(storageKey(userId))
  } catch {
    return null
  }
}

export function selectPersonalBackground(
  userId: string,
  fileId: string | null,
  preview?: Blob,
) {
  if (fileId) localStorage.setItem(storageKey(userId), fileId)
  else localStorage.removeItem(storageKey(userId))
  clearCurrent()
  if (preview) currentBackgroundUrl.value = createResourceUrl(preview)
  else if (fileId) void loadPersonalBackground(userId)
}

export async function loadPersonalBackground(userId: string) {
  clearCurrent()
  if (!userId) return
  const fileId = getPersonalBackgroundFileId(userId)
  if (!fileId) return
  const sequence = requestSequence
  const generation = resourceGeneration.value
  try {
    const blob = await fileApi.blob(fileId, 'assets')
    if (
      sequence !== requestSequence ||
      generation !== resourceGeneration.value ||
      getPersonalBackgroundFileId(userId) !== fileId ||
      !blob.type.toLowerCase().startsWith('image/')
    )
      return
    currentBackgroundUrl.value = createResourceUrl(blob)
  } catch {
    if (sequence === requestSequence) currentBackgroundUrl.value = null
  }
}
