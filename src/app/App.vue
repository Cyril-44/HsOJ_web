<script setup lang="ts">
import { NConfigProvider } from 'naive-ui'
import { useTheme } from '../shared/theme/useTheme'

const { naiveTheme } = useTheme()
</script>

<template>
  <NConfigProvider :theme="naiveTheme">
    <RouterView />
  </NConfigProvider>
</template>
