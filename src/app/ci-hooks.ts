import { downloadBatchFiles, fileApi } from '../features/file/api'
import { uploadAccountKey, uploadQueue } from '../features/file/upload-jobs'
import { http } from '../shared/api/http'
import { setRecaptchaSettings } from '../shared/domain/recaptcha-settings'

export type BrowserCiHooks = {
  fileApi: typeof fileApi
  downloadBatchFiles: typeof downloadBatchFiles
  http: typeof http
  setRecaptchaSettings: typeof setRecaptchaSettings
  uploadQueue: typeof uploadQueue
  uploadAccountKey: typeof uploadAccountKey
}

declare global {
  interface Window {
    __hsojCiHooks?: BrowserCiHooks
  }
}

export function installBrowserCiHooks() {
  window.__hsojCiHooks = {
    fileApi,
    downloadBatchFiles,
    http,
    setRecaptchaSettings,
    uploadQueue,
    uploadAccountKey,
  }
}
