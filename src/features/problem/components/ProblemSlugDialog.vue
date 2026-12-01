<script setup lang="ts">
import { computed, ref, watch } from 'vue'
import { useI18n } from 'vue-i18n'
import { changeProblemSlug } from '../slug-api'
import { getApiErrorMessage } from '../../../shared/api/http'
import { validateSlug } from '../../../shared/forms/validation'

const props = defineProps<{
  slug: string
  problemId: string
  beforeChange: () => Promise<boolean>
}>()
const emit = defineEmits<{
  changed: [result: { id: string; previousSlug: string; slug: string }]
}>()

const { t } = useI18n()
const dialog = ref<HTMLDialogElement | null>(null)
const targetSlug = ref('')
const reason = ref('')
const acknowledged = ref(false)
const error = ref('')
const busy = ref(false)
const formError = computed(() => validateSlug(targetSlug.value))

function open() {
  targetSlug.value = props.slug
  reason.value = ''
  acknowledged.value = false
  error.value = ''
  dialog.value?.showModal()
}

async function submit() {
  if (busy.value) return
  const next = targetSlug.value.trim()
  const validation = validateSlug(next)
  if (validation) {
    error.value = validation
    return
  }
  if (next === props.slug) {
    error.value = t('problemEditor.manage.slugUnchanged')
    return
  }
  if (!reason.value.trim() || !acknowledged.value) return

  const sourceSlug = props.slug
  const sourceProblemId = props.problemId
  busy.value = true
  error.value = ''
  try {
    if (!(await props.beforeChange())) return
    if (props.slug !== sourceSlug || props.problemId !== sourceProblemId) {
      error.value = t('problemEditor.manage.slugIdentityChanged')
      return
    }
    const result = await changeProblemSlug(sourceSlug, {
      slug: next,
      expectedProblemId: sourceProblemId,
      confirmLinkLoss: true,
      reason: reason.value.trim(),
    })
    // A result is only applied while this dialog still represents the same source.
    if (result.id !== sourceProblemId || result.previousSlug !== sourceSlug) {
      error.value = t('problemEditor.manage.slugIdentityChanged')
      return
    }
    dialog.value?.close()
    emit('changed', result)
  } catch (cause) {
    error.value = getApiErrorMessage(cause)
  } finally {
    busy.value = false
  }
}

watch(targetSlug, () => {
  if (error.value) error.value = ''
})

defineExpose({ open, busy })
</script>

<template>
  <dialog
    ref="dialog"
    class="problem-slug-dialog"
    :aria-label="$t('problemEditor.manage.changeSlug')"
    @cancel="busy && $event.preventDefault()"
  >
    <form
      novalidate
      @submit.prevent="submit"
    >
      <h2>{{ $t('problemEditor.manage.changeSlug') }}</h2>
      <label for="problem-new-slug">{{
        $t('problemEditor.manage.slugLabel')
      }}</label>
      <input
        id="problem-new-slug"
        v-model="targetSlug"
        maxlength="128"
        autocapitalize="off"
        spellcheck="false"
        :disabled="busy"
        :aria-invalid="Boolean(error || formError)"
        aria-describedby="problem-slug-hint"
      >
      <p
        id="problem-slug-hint"
        class="muted"
      >
        {{ $t('problemEditor.manage.slugFormat') }}
      </p>
      <label for="problem-slug-reason">{{
        $t('problemEditor.manage.slugReason')
      }}</label>
      <textarea
        id="problem-slug-reason"
        v-model="reason"
        rows="3"
        maxlength="500"
        required
        :disabled="busy"
      />
      <label class="slug-acknowledgement">
        <input
          v-model="acknowledged"
          type="checkbox"
          :disabled="busy"
        >
        <span>{{ $t('problemEditor.manage.slugLinkLoss') }}</span>
      </label>
      <p
        v-if="error || formError"
        class="error-text"
        role="alert"
      >
        {{ error || formError }}
      </p>
      <div class="slug-dialog-actions">
        <button
          type="button"
          class="secondary"
          :disabled="busy"
          @click="dialog?.close()"
        >
          {{ $t('common.cancel') }}
        </button>
        <button
          type="submit"
          class="primary"
          :disabled="
            busy || Boolean(formError) || !reason.trim() || !acknowledged
          "
        >
          {{
            busy ? $t('common.saving') : $t('problemEditor.manage.changeSlug')
          }}
        </button>
      </div>
    </form>
  </dialog>
</template>

<style scoped>
.problem-slug-dialog {
  width: min(480px, calc(100vw - 32px));
  padding: 24px;
  border: 1px solid var(--border);
  border-radius: 12px;
  background: var(--surface);
  color: var(--text);
  box-shadow: 0 18px 44px #0005;
}
.problem-slug-dialog::backdrop {
  background: rgb(0 0 0 / 60%);
}
.problem-slug-dialog form {
  display: grid;
  gap: 12px;
}
.problem-slug-dialog h2,
.problem-slug-dialog p {
  margin: 0;
}
.problem-slug-dialog input:not([type='checkbox']),
.problem-slug-dialog textarea {
  width: 100%;
}
.slug-acknowledgement {
  display: flex;
  align-items: flex-start;
  gap: 9px;
  line-height: 1.45;
}
.slug-acknowledgement input {
  margin-top: 3px;
  flex: none;
}
.slug-dialog-actions {
  display: flex;
  justify-content: flex-end;
  gap: 8px;
}
</style>
