<script setup lang="ts">
import { computed, ref, watch } from 'vue'
import { useI18n } from 'vue-i18n'
import ReasonAction from '../../../shared/components/ReasonAction.vue'
import ConfirmDialog from '../../../shared/components/ConfirmDialog.vue'

const props = defineProps<{
  revision: number
  scope: 'all' | 'files' | 'acl'
  autoReason: string
  disabled?: boolean
}>()
const emit = defineEmits<{ run: [reason: string] }>()
const { t } = useI18n()
const confirmation = ref<InstanceType<typeof ConfirmDialog> | null>(null)
const pendingReason = ref<string>()
const confirmationKey = computed(
  () => `${props.scope}:${props.revision}:${Boolean(props.disabled)}`,
)
watch(confirmationKey, () => {
  pendingReason.value = undefined
})
function request(reason: string) {
  if (props.disabled) return
  pendingReason.value = reason
  confirmation.value?.show()
}
function confirm() {
  if (props.disabled || pendingReason.value === undefined) return
  const reason = pendingReason.value
  pendingReason.value = undefined
  emit('run', reason)
}
</script>

<template>
  <ReasonAction
    :action-label="t('common.restore')"
    :auto-reason="autoReason"
    :disabled="disabled"
    @run="request"
  />
  <ConfirmDialog
    :key="confirmationKey"
    ref="confirmation"
    :title="t('historyRestore.title', { revision })"
    :message="t(`historyRestore.${scope}`)"
    :confirm-label="t('common.restore')"
    @confirm="confirm"
    @cancel="pendingReason = undefined"
  />
</template>
