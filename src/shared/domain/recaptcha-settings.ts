import { shallowRef } from 'vue'
import { responseData, responseError } from '../api/response'

export type RecaptchaPolicy = {
  version: number
  action: string
  defaultEnabled: boolean
  availability?: string
}

/** One OpenAPI operation. `captcha: null` is an explicit exemption. */
export type RecaptchaOperation = {
  operationId: string
  method: string
  path: string
  family: string
  captcha?: RecaptchaPolicy | null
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
  deploymentEnabled: boolean
}
export type RecaptchaSettings = Omit<PublicRecaptchaSettings, 'revision'> & {
  revision: RecaptchaRevision
}

export const recaptchaSettings = shallowRef<PublicRecaptchaSettings>()
let pending: Promise<PublicRecaptchaSettings> | undefined
let generation = 0
let loadedAt = 0
const policyLifetimeMs = 30_000

export function setRecaptchaSettings(value: PublicRecaptchaSettings) {
  generation += 1
  loadedAt = Date.now()
  recaptchaSettings.value = value
}

/** The public catalog is fetched without a token and has no guessed fallback. */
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
    const response = await fetch(`${base}/auth/recaptcha-policy`, {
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
      !Array.isArray(value?.catalog) ||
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

function templateMatches(template: string, concretePath: string): boolean {
  const pattern = template
    .split('/')
    .map((segment) =>
      /^\{[^/]+\}$/.test(segment) || /^:[^/]+$/.test(segment)
        ? '[^/]+'
        : segment.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'),
    )
    .join('/')
  return new RegExp(`^${pattern}/?$`).test(concretePath)
}

const fixedExemptOperations: Array<{ method: string; path: string }> = [
  { method: 'GET', path: '/auth/me' },
  { method: 'GET', path: '/auth/capabilities' },
  { method: 'POST', path: '/auth/refresh' },
  { method: 'POST', path: '/auth/logout' },
  { method: 'GET', path: '/auth/recaptcha-policy' },
  { method: 'GET', path: '/healthz' },
  { method: 'GET', path: '/i18n/locales' },
  { method: 'GET', path: '/i18n/translations' },
  { method: 'GET', path: '/site-pages/{page}' },
  { method: 'GET', path: '/personal/files/import/domains' },
  { method: 'GET', path: '/personal/files/{id}/download-url' },
  { method: 'POST', path: '/personal/files' },
]

/** Operations explicitly exempted by the HTTP contract; skip policy bootstrap for them. */
export function isFixedRecaptchaExempt(path: string, method: string): boolean {
  const cleanPath = path.split(/[?#]/, 1)[0] ?? path
  const verb = method.toUpperCase()
  return (
    fixedExemptOperations.some(
      (operation) =>
        operation.method === verb &&
        templateMatches(operation.path, cleanPath),
    ) ||
    (verb === 'POST' && /^\/auth\/recaptcha\/[^/]+\/?$/.test(cleanPath))
  )
}

export type ResolveRecaptchaPolicyOptions = {
  /** Re-fetch before retrying an explicit CAPTCHA rejection. */
  force?: boolean
  /** This payload/category is explicitly exempt under the route contract. */
  exempt?: boolean
}

/** Resolve a request against exact OpenAPI method/path rows, preferring literal routes. */
export function findRecaptchaOperation(
  settings: PublicRecaptchaSettings,
  path: string,
  method: string,
) {
  const cleanPath = path.split(/[?#]/, 1)[0] ?? path
  const verb = method.toUpperCase()
  return settings.catalog
    .filter(
      (operation) =>
        operation.method.toUpperCase() === verb &&
        templateMatches(operation.path, cleanPath),
    )
    .sort((a, b) => {
      const literals = (value: string) =>
        value
          .split('/')
          .filter(
            (segment) =>
              !/^\{[^/]+\}$/.test(segment) && !/^:[^/]+$/.test(segment),
          ).length
      return literals(b.path) - literals(a.path)
    })[0]
}

/** Nil captcha and absent catalog operations are exempt; no local defaults are guessed. */
export async function resolveRecaptchaPolicy(
  path: string,
  method: string,
  options: ResolveRecaptchaPolicyOptions = {},
): Promise<string | null> {
  if (options.exempt || isFixedRecaptchaExempt(path, method)) return null
  const force = options.force ?? false
  const cached =
    !force &&
    recaptchaSettings.value &&
    Date.now() - loadedAt < policyLifetimeMs
  let settings = await loadRecaptchaSettings(force)
  let operation = findRecaptchaOperation(settings, path, method)
  const enabled = (value: PublicRecaptchaSettings) => {
    if (!value.deploymentEnabled || !operation?.captcha) return false
    return value.revision.enabled[operation.operationId] === true
  }
  if (cached && enabled(settings)) {
    settings = await loadRecaptchaSettings(true)
    operation = findRecaptchaOperation(settings, path, method)
  }
  if (!settings.deploymentEnabled || !operation?.captcha) return null
  if (operation.captcha.version !== 3) return null
  if (settings.revision.enabled[operation.operationId] !== true) return null
  return operation.captcha.action || null
}
