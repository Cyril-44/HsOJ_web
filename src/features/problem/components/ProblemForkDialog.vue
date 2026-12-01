<script setup lang="ts">
import { ref } from 'vue'
import { problemApi } from '../api'
import { createIdempotencyKey, getApiErrorMessage } from '../../../shared/api/http'
import { validateSlug } from '../../../shared/forms/validation'

const props = defineProps<{
  slug: string
  revisionId: string
}>()
const emit = defineEmits<{
  forked: [newSlug: string]
}>()

const dialog = ref<HTMLDialogElement | null>(null)
const targetSlug = ref('')
const error = ref('')
const busy = ref(false)
let forkSource = ''
let forkKey = ''

function open() {
  targetSlug.value = ''
  error.value = ''
  dialog.value?.showModal()
}

async function submit() {
  if (!props.slug || !props.revisionId || busy.value) return
  const target = targetSlug.value.trim()
  error.value = validateSlug(target) ?? ''
  if (error.value) return
  const source = `${props.slug}:${props.revisionId}:${target}`
  if (source !== forkSource) {
    forkSource = source
    forkKey = createIdempotencyKey()
  }
  busy.value = true
  try {
    const copy = await problemApi.fork(
      props.slug,
      props.revisionId,
      target,
      forkKey,
    )
    dialog.value?.close()
    emit('forked', copy.slug)
  } catch (cause) {
    error.value = getApiErrorMessage(cause)
  } finally {
    busy.value = false
  }
}

defineExpose({ open, busy })
</script>

<template>
  <dialog
    ref="dialog"
    class="problem-fork-dialog"
    :aria-label="$t('fork.problem')"
    @cancel="busy && $event.preventDefault()"
  >
    <form novalidate @submit.prevent="submit">
      <h2>{{ $t('fork.problem') }}</h2>
      <label for="fork-target-slug">{{ $t('fork.slug') }}</label>
      <input
        id="fork-target-slug"
        v-model="targetSlug"
        autofocus
        maxlength="128"
        autocapitalize="off"
        spellcheck="false"
        :placeholder="`${slug.slice(0, 110)}_copy`"
        :disabled="busy"
        :aria-invalid="Boolean(error)"
        :aria-describedby="error ? 'fork-slug-error' : undefined"
        @input="error = ''"
      />
      <p
        v-if="error"
        id="fork-slug-error"
        class="error-text"
        role="alert"
      >
        {{ error }}
      </p>
      <div class="fork-dialog-actions">
        <button
          type="button"
          class="secondary"
          :disabled="busy"
          @click="dialog?.close()"
        >
          {{ $t('common.cancel') }}
        </button>
        <button type="submit" class="primary" :disabled="busy">
          {{ busy ? $t('fork.cloning') : $t('fork.problem') }}
        </button>
      </div>
    </form>
  </dialog>
</template>

<style scoped>
.problem-fork-dialog {
  width: min(420px, calc(100vw - 32px));
  padding: 24px;
  border: 1px solid var(--border);
  border-radius: 12px;
  background: var(--surface);
  color: var(--text);
  box-shadow: 0 18px 44px #0005;
}
.problem-fork-dialog::backdrop {
  background: rgb(0 0 0 / 60%);
}
.problem-fork-dialog form {
  display: grid;
  gap: 12px;
}
.problem-fork-dialog h2,
.problem-fork-dialog p {
  margin: 0;
}
.problem-fork-dialog input[aria-invalid='true'] {
  border-color: var(--danger, #ef4444);
}
.fork-dialog-actions {
  display: flex;
  justify-content: flex-end;
  gap: 8px;
  margin-top: 8px;
}
</style>
