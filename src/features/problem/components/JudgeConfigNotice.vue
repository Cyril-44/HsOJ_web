<script setup lang="ts">
import type { JudgeConfig } from '../judge-config'
import { isDualSource } from '../judge-config'
defineProps<{ type: string; config: JudgeConfig }>()
</script>
<template>
  <aside
    v-if="
      type === 'interactive' ||
        type === 'communication' ||
        config.headers?.length ||
        config.wrap
    "
    class="card judge-notice"
  >
    <p v-if="type === 'interactive' || type === 'communication'">
      {{ $t('judgeConfig.orchestrated') }}
    </p>
    <p v-if="isDualSource(type, config)">
      {{ $t('judgeConfig.dualHint') }}
    </p>
    <p v-if="isDualSource(type, config) && (config.communication?.main || config.communication?.partner)">
      {{ $t('judgeConfig.perSourceWrapHint') }}
      <template v-if="config.communication?.main">
        {{ $t('judgeConfig.mainProgram') }}✓
      </template>
      <template v-if="config.communication?.partner">
        {{ $t('judgeConfig.partnerProgram') }}✓
      </template>
    </p>
    <p v-if="config.headers?.length">
      {{ $t('judgeConfig.includeHint') }}
      <code
        v-for="header in config.headers"
        :key="header.name"
      >{{ header.name }}
      </code>
    </p>
    <p v-if="config.wrap">
      {{ $t('judgeConfig.wrapHint') }}
    </p>
  </aside>
</template>
