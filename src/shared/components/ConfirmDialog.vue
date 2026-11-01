<script setup lang="ts">
import { onBeforeUnmount, ref } from 'vue'
import IconButton from './IconButton.vue'

/**
 * 通用确认对话框（原生 <dialog>，模态）。
 * 危险操作（删除等）点击后先经此窗确认再执行；
 * show() 打开，confirm 事件里执行动作，Esc/取消触发 cancel。
 */
const props = withDefaults(
  defineProps<{
    title: string
    message: string
    confirmLabel?: string
    cancelLabel?: string
    danger?: boolean
  }>(),
  {
    confirmLabel: '',
    cancelLabel: '',
    danger: false,
  },
)
const emit = defineEmits<{ confirm: []; cancel: [] }>()

const dialog = ref<HTMLDialogElement | null>(null)

function show() {
  dialog.value?.showModal()
}

function close(confirmed: boolean) {
  if (!dialog.value?.open) return
  dialog.value.close()
  if (confirmed) emit('confirm')
  else emit('cancel')
}

function onCancel() {
  emit('cancel')
}

onBeforeUnmount(() => dialog.value?.close())

defineExpose({ show })
void props
</script>

<template>
  <dialog
    ref="dialog"
    class="confirm-dialog"
    :aria-label="title"
    @cancel="onCancel"
  >
    <header class="confirm-header">
      <h2>{{ title }}</h2>
      <IconButton @click="close(false)" />
    </header>
    <p class="confirm-message">
      {{ message }}
    </p>
    <div class="confirm-actions">
      <button
        type="button"
        class="secondary"
        @click="close(false)"
      >
        {{ cancelLabel || $t('common.cancel') }}
      </button>
      <button
        type="button"
        :class="danger ? 'danger' : 'primary'"
        autofocus
        @click="close(true)"
      >
        {{ confirmLabel || $t('common.confirm') }}
      </button>
    </div>
  </dialog>
</template>

<style scoped>
.confirm-dialog {
  min-width: min(420px, calc(100vw - 48px));
  padding: 22px 24px;
  border: 1px solid var(--border);
  border-radius: 12px;
  background: var(--surface);
  color: inherit;
  box-shadow: 0 18px 44px #00000033;
}
.confirm-dialog::backdrop {
  background: rgb(0 0 0 / 60%);
}
.confirm-header {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 16px;
  margin-bottom: 10px;
}
.confirm-dialog h2 {
  margin: 0;
  font-size: 1.05rem;
}
.confirm-message {
  margin: 0 0 18px;
  color: var(--muted);
  line-height: 1.55;
}
.confirm-actions {
  display: flex;
  justify-content: flex-end;
  gap: 10px;
}
</style>
