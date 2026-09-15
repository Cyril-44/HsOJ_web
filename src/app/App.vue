<script setup lang="ts">
import RecaptchaChallenge from '../shared/components/RecaptchaChallenge.vue'
import { NConfigProvider } from 'naive-ui'
import { onMounted } from 'vue'
import { useAuthStore } from '../features/auth/stores/auth'
import { useTheme } from '../shared/theme/useTheme'

const { naiveTheme } = useTheme()
const auth = useAuthStore()
onMounted(() => auth.loadCurrentUser())
</script>

<template>
  <NConfigProvider :theme="naiveTheme">
    <RouterView />
    <RecaptchaChallenge />
  </NConfigProvider>
</template>
