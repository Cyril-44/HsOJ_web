<script setup lang="ts">
import NotificationCenter from '../shared/notifications/NotificationCenter.vue'
import { NConfigProvider, type GlobalThemeOverrides } from 'naive-ui'
import { onMounted, watch } from 'vue'
import { useAuthStore } from '../features/auth/stores/auth'
import { useTheme } from '../shared/theme/useTheme'
import UploadQueuePanel from '../features/file/UploadQueuePanel.vue'
import DownloadQueuePanel from '../features/file/DownloadQueuePanel.vue'
import PageTransitionOverlay from '../shared/navigation/PageTransitionOverlay.vue'
import { uploadQueue } from '../features/file/upload-jobs'
import { downloadQueue } from '../features/file/download-jobs'
import { resourceGeneration } from '../shared/files/resources'
import { useI18n } from 'vue-i18n'
import { isRecaptchaV3Configured } from '../shared/domain/useRecaptcha'
import {
  cdnProvider,
  isAssetCdnSelectionEnabled,
  selectAssetCdn,
  type CdnProvider,
} from '../shared/assets/cdn'

const themeOverrides: GlobalThemeOverrides = {
  Button: {
    borderRadiusTiny: '4px',
    borderRadiusSmall: '4px',
    borderRadiusMedium: '4px',
    borderRadiusLarge: '4px',
    heightTiny: '24px',
    heightSmall: '28px',
    heightMedium: '32px',
    heightLarge: '36px',
    paddingTiny: '0 6px',
    paddingSmall: '0 8px',
    paddingMedium: '0 12px',
    paddingLarge: '0 14px',
    fontSizeMedium: '14px',
    fontWeight: '600',
  },
}

const { naiveTheme } = useTheme()
const auth = useAuthStore()
const { t } = useI18n()
const showRecaptchaAttribution = isRecaptchaV3Configured()
const showCdnSelector = isAssetCdnSelectionEnabled()
const cdnOptions: { value: CdnProvider; label: string }[] = [
  { value: 'cdnjs', label: 'CDNJS' },
  { value: 'jsdelivr', label: 'jsDelivr' },
  { value: 'unpkg', label: 'Unpkg' },
  {
    value: 'zstatic',
    label: 'ZStatic · China route',
  },
]
function onCdnSelection(event: Event) {
  const value = (event.target as HTMLSelectElement).value
  if (cdnOptions.some((option) => option.value === value)) {
    selectAssetCdn(value as CdnProvider)
  }
}
onMounted(() => auth.loadCurrentUser())
watch(
  () => `${auth.user?.id ?? ''}:${resourceGeneration.value}`,
  (value) => {
    uploadQueue.setAccount(value)
    downloadQueue.setAccount(value)
  },
  { immediate: true },
)
</script>

<template>
  <NConfigProvider
    :theme="naiveTheme"
    :theme-overrides="themeOverrides"
    :class="{ 'chat-viewport': $route.name === 'chat' }"
  >
    <PageTransitionOverlay />
    <NotificationCenter />
    <div class="transfer-tray">
      <UploadQueuePanel />
      <DownloadQueuePanel />
    </div>
    <RouterView v-slot="{ Component, route }">
      <div
        v-if="showCdnSelector && !route.meta.ideWorkspace"
        class="asset-cdn-shell"
        aria-label="Asset CDN selection"
      >
        <label for="asset-cdn-provider">Asset CDN</label>
        <select
          id="asset-cdn-provider"
          :value="cdnProvider ?? ''"
          @change="onCdnSelection"
        >
          <option
            v-for="option in cdnOptions"
            :key="option.value"
            :value="option.value"
          >
            {{ option.label }}
          </option>
        </select>
      </div>
      <Transition name="ide-workspace" appear>
        <component :is="Component" v-if="route.meta.ideWorkspace" />
      </Transition>
      <component :is="Component" v-if="!route.meta.ideWorkspace" />
      <footer
        v-if="showRecaptchaAttribution && !route.meta.ideWorkspace"
        class="recaptcha-attribution"
      >
        {{ t('recaptcha.attributionPrefix') }}
        <a
          href="https://policies.google.com/privacy"
          target="_blank"
          rel="noopener noreferrer"
          >{{ t('recaptcha.privacyPolicy') }}</a
        >
        {{ t('recaptcha.attributionAnd') }}
        <a
          href="https://policies.google.com/terms"
          target="_blank"
          rel="noopener noreferrer"
          >{{ t('recaptcha.termsOfService') }}</a
        >
        {{ t('recaptcha.attributionSuffix') }}
      </footer>
    </RouterView>
  </NConfigProvider>
</template>

<style scoped>
.chat-viewport {
  display: grid;
  height: 100dvh;
  grid-template-columns: auto minmax(0, 1fr);
  grid-template-rows: minmax(0, 1fr) auto;
}
.chat-viewport .asset-cdn-shell {
  grid-area: 2 / 1;
  padding-block: 3px;
}
.chat-viewport .recaptcha-attribution {
  grid-area: 2 / 2;
  align-self: center;
  padding-block: 3px;
}
@media (max-width: 600px) {
  .chat-viewport .asset-cdn-shell {
    flex-direction: column;
    justify-content: center;
    gap: 2px;
    padding: 2px 4px;
    font-size: 11px;
  }
  .chat-viewport .recaptcha-attribution {
    padding-inline: 6px;
    font-size: 11px;
  }
}
.asset-cdn-shell {
  display: flex;
  align-items: center;
  justify-content: flex-end;
  gap: 0.5rem;
  padding: 0.35rem 1rem;
  color: var(--muted);
  font-size: 0.75rem;
}

.asset-cdn-shell select {
  max-width: min(22rem, 65vw);
  padding: 0.2rem 0.35rem;
  border: 1px solid var(--border);
  border-radius: 4px;
  background: var(--surface);
  color: var(--text);
  font: inherit;
}

.transfer-tray {
  position: fixed;
  right: 1rem;
  bottom: 1rem;
  z-index: 85;
  display: flex;
  flex-direction: row-reverse;
  align-items: flex-end;
  gap: 0.65rem;
  max-width: calc(100vw - 2rem);
  max-height: calc(100dvh - 4.5rem);
  pointer-events: none;
}

@media (max-width: 860px) {
  .transfer-tray {
    flex-direction: column;
    width: min(23rem, calc(100vw - 2rem));
  }
}
</style>
