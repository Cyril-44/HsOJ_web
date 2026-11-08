import { computed, readonly, ref } from 'vue'

export type CdnProvider = 'cdnjs' | 'jsdelivr' | 'unpkg' | 'zstatic'

const storageKey = 'hsoj.asset-cdn-provider'
const providers: CdnProvider[] = ['cdnjs', 'jsdelivr', 'unpkg', 'zstatic']
const cdnMode =
  import.meta.env.PROD && import.meta.env.VITE_ASSET_MODE === 'cdn'
const zstaticEnabled = import.meta.env.VITE_ENABLE_ZSTATIC_CDN === 'true'

function isProvider(value: string | null): value is CdnProvider {
  return value !== null && providers.includes(value as CdnProvider)
}

function readStoredProvider(): CdnProvider | undefined {
  if (!cdnMode || typeof localStorage === 'undefined') return undefined
  try {
    const stored = localStorage.getItem(storageKey)
    if (!isProvider(stored)) {
      if (stored !== null) localStorage.removeItem(storageKey)
      return undefined
    }
    if (stored === 'zstatic' && !zstaticEnabled) {
      localStorage.removeItem(storageKey)
      return undefined
    }
    return stored
  } catch {
    return undefined
  }
}

const selectedProvider = ref<CdnProvider | undefined>(readStoredProvider())

export const cdnProvider = readonly(
  computed(() => (cdnMode ? selectedProvider.value : undefined)),
)

export function getAssetCdn(): CdnProvider | undefined {
  return cdnProvider.value
}

export function isAssetCdnSelectionEnabled(): boolean {
  return cdnMode
}

export function isZstaticCdnEnabled(): boolean {
  return zstaticEnabled
}

export function selectAssetCdn(provider: CdnProvider): void {
  if (!cdnMode || (provider === 'zstatic' && !zstaticEnabled)) return
  selectedProvider.value = provider
  try {
    localStorage.setItem(storageKey, provider)
  } catch {
    // Keep the current choice for this page even when browser storage is unavailable.
  }
}
