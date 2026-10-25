import { shallowRef } from 'vue'
import {
  isRecaptchaV2Configured,
  isRecaptchaV3Configured,
} from './useRecaptcha'
import { responseData, responseError } from '../api/response'

export type RecaptchaOperation = {
  id: string
  group: string
  action: string
  version: number
  methods: string[]
  pattern: string
  defaultEnabled: boolean
}
export type RecaptchaRevision = {
  id: string
  revisionNo: number
  enabled: Record<string, boolean>
  changedBy: string
  reason: string
  createdAt: string
}
export type PublicRecaptchaSettings = {
  revision: Pick<RecaptchaRevision, 'revisionNo' | 'enabled'>
  catalog: RecaptchaOperation[]
  groups: string[]
  deploymentEnabled: boolean
}
export type RecaptchaSettings = PublicRecaptchaSettings & {
  revision: RecaptchaRevision
}
export const recaptchaSettings = shallowRef<PublicRecaptchaSettings>()
let pending: Promise<PublicRecaptchaSettings> | undefined
let generation = 0
let loadedAt = 0
// Browser bootstrap only; every server request reads the current PostgreSQL revision.
const policyLifetimeMs = 30_000
export function setRecaptchaSettings(value: PublicRecaptchaSettings) {
  generation += 1
  loadedAt = Date.now()
  recaptchaSettings.value = value
}
/** Bootstrap is public and never requests a CAPTCHA of its own. No failure fallback. */
export async function loadRecaptchaSettings(
  force = false,
): Promise<PublicRecaptchaSettings> {
  if (
    !force &&
    recaptchaSettings.value &&
    Date.now() - loadedAt < policyLifetimeMs
  )
    return recaptchaSettings.value
  if (pending) return pending
  const currentGeneration = generation
  pending = (async () => {
    const base = (
      import.meta.env.VITE_API_BASE_URL?.trim() || 'http://localhost:8080'
    ).replace(/\/+$/, '')
    const response = await fetch(`${base}/security/recaptcha-policy`, {
      credentials: 'include',
      cache: 'no-store',
      redirect: 'error',
      signal: AbortSignal.timeout(10000),
    })
    const value = responseData<PublicRecaptchaSettings>(
      await response.text(),
      response.status,
    )
    if (
      !value?.catalog?.length ||
      !value.revision?.enabled ||
      typeof value.deploymentEnabled !== 'boolean'
    )
      throw responseError(response.status)
    if (generation === currentGeneration) {
      recaptchaSettings.value = value
      loadedAt = Date.now()
    }
    return recaptchaSettings.value ?? value
  })()
  try {
    return await pending
  } finally {
    pending = undefined
  }
}
export function findRecaptchaOperation(
  settings: PublicRecaptchaSettings,
  path: string,
  method: string,
) {
  path = path.split(/[?#]/, 1)[0] ?? path
  if (path === '/domains/0' || /\/(me|scoreboard|events)$/.test(path))
    return undefined
  return settings.catalog.find(
    (o) =>
      o.methods.includes(method.toUpperCase()) &&
      new RegExp(o.pattern).test(path),
  )
}
export async function resolveRecaptchaPolicy(
  path: string,
  method: string,
  fallback: string | null,
  force = false,
): Promise<string | null> {
  if (
    /^\/(auth\/(me|refresh|logout)|i18n|security|ws)(\/|$)/.test(path) ||
    path === '/domains/0'
  )
    return fallback
  if (!isRecaptchaV3Configured() && !isRecaptchaV2Configured()) return fallback
  // A cached enabled flag must not start a Google request after an admin
  // disabled the operation in another tab. Revalidate that decision first;
  // cached disabled flags remain cheap and the API enforces any later enable.
  const cached =
    !force &&
    recaptchaSettings.value &&
    Date.now() - loadedAt < policyLifetimeMs
  let settings = await loadRecaptchaSettings(force)
  let op = findRecaptchaOperation(settings, path, method)
  if (
    cached &&
    settings.deploymentEnabled &&
    (op ? op.version === 3 && settings.revision.enabled[op.id] : fallback)
  ) {
    settings = await loadRecaptchaSettings(true)
    op = findRecaptchaOperation(settings, path, method)
  }
  if (!settings.deploymentEnabled) return null
  if (!op) return fallback
  return op.version === 3 && settings.revision.enabled[op.id] ? op.action : null
}
