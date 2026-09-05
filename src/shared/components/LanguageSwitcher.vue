<script setup lang="ts">
import { NSelect } from 'naive-ui'
import { useLocale } from '../i18n/useLocale'
import type { Locale } from '../i18n/types'

const { locale, setLocale } = useLocale()
</script>
<template>
  <NSelect
    :value="locale"
    size="small"
    :options="[
      { label: '中文', value: 'zh-CN' },
      { label: 'English', value: 'en-US' },
    ]"
    @update:value="(value) => setLocale(value as Locale)"
  />
</template>
