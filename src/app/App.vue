<script setup lang="ts">
import NotificationCenter from '../shared/notifications/NotificationCenter.vue'
import { NConfigProvider, type GlobalThemeOverrides } from 'naive-ui'
import { onMounted, watch } from 'vue'
import { useAuthStore } from '../features/auth/stores/auth'
import { useTheme } from '../shared/theme/useTheme'
import UploadQueuePanel from '../features/file/UploadQueuePanel.vue'
import { uploadQueue } from '../features/file/upload-jobs'
import { resourceGeneration } from '../shared/files/resources'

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
onMounted(() => auth.loadCurrentUser())
watch(
  () => `${auth.user?.id ?? ''}:${resourceGeneration.value}`,
  (value) => uploadQueue.setAccount(value),
  { immediate: true },
)
</script>

<template>
  <NConfigProvider :theme="naiveTheme" :theme-overrides="themeOverrides">
    <NotificationCenter />
    <UploadQueuePanel />
    <RouterView v-slot="{ Component, route }">
      <Transition name="ide-workspace" appear>
        <component :is="Component" v-if="route.meta.ideWorkspace" />
      </Transition>
      <component :is="Component" v-if="!route.meta.ideWorkspace" />
    </RouterView>
  </NConfigProvider>
</template>
