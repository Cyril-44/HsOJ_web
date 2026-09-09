<script setup lang="ts">
import type { Permission } from '../types'
import { usePermission } from '../permissions/usePermission'

const props = defineProps<{ permission: Permission }>()
const { can } = usePermission()
</script>
<template>
  <slot v-if="can(props.permission)" />
  <span
    v-else
    class="muted"
  >{{ $t('team.forbidden') }}</span>
</template>
