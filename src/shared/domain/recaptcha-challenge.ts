import { shallowRef } from 'vue'
import { i18n } from '../i18n'
import { isRecaptchaV2Configured } from './useRecaptcha'

type Challenge = {
  resolve: (token: string) => void
  reject: (error: Error) => void
}
export const recaptchaChallenge = shallowRef<Challenge | null>(null)
let queue = Promise.resolve()
let generation = 0

/** Queue concurrent requests so each checkbox response belongs to exactly one request. */
export function requestRecaptchaV2Token(): Promise<string | null> {
  if (!isRecaptchaV2Configured()) return Promise.resolve(null)
  const requestedGeneration = generation
  const result = queue.then(
    () =>
      new Promise<string>((resolve, reject) => {
        if (requestedGeneration !== generation) {
          reject(new Error(i18n.global.t('captcha.cancelled')))
          return
        }
        recaptchaChallenge.value = { resolve, reject }
      }),
  )
  queue = result.then(
    () => undefined,
    () => undefined,
  )
  return result
}

export function finishRecaptchaChallenge(token?: string) {
  const challenge = recaptchaChallenge.value
  recaptchaChallenge.value = null
  if (token) challenge?.resolve(token)
  else challenge?.reject(new Error(i18n.global.t('captcha.cancelled')))
}

/** Route changes discard all waiting operations, including queued challenges. */
export function cancelRecaptchaChallenges() {
  generation++
  finishRecaptchaChallenge()
}
