<script setup lang="ts">
import { computed, ref, watch } from 'vue'
import { useI18n } from 'vue-i18n'
import { contestApi } from '../api'
import { localDateTime } from '../rules'
import type { ContestRules, VirtualParticipation } from '../types'
import { getApiErrorMessage } from '../../../shared/api/http'

const props = defineProps<{
  open: boolean
  contest: ContestRules
  existingVirtual?: VirtualParticipation | null
}>()

const emit = defineEmits<{
  close: []
  started: [virtual: VirtualParticipation]
}>()

const { t } = useI18n()

const mode = ref<'now' | 'scheduled'>('now')
const scheduledLocal = ref('')
const submitting = ref(false)
const error = ref('')

const durationMs = computed(() => {
  const diff =
    Date.parse(props.contest.endsAt) - Date.parse(props.contest.startsAt)
  return diff > 0 ? diff : 0
})

const durationLabel = computed(() => {
  const mins = Math.max(1, Math.round(durationMs.value / 60_000))
  const hours = Math.floor(mins / 60)
  const rem = mins % 60
  if (hours > 0 && rem > 0) return `${hours}h ${rem}m`
  if (hours > 0) return `${hours}h`
  return `${mins}m`
})

const minLocalInput = computed(() =>
  localDateTime(new Date(Date.now()).toISOString()),
)

const computedEndPreview = computed(() => {
  const startMs =
    mode.value === 'now'
      ? Date.now()
      : scheduledLocal.value
        ? new Date(scheduledLocal.value).getTime()
        : Number.NaN
  if (!Number.isFinite(startMs) || durationMs.value <= 0) return '—'
  return new Date(startMs + durationMs.value).toLocaleString()
})

watch(
  () => [props.open, props.existingVirtual?.id] as const,
  ([isOpen]) => {
    if (!isOpen) return
    error.value = ''
    if (props.existingVirtual && props.existingVirtual.status === 'upcoming') {
      mode.value = 'scheduled'
      scheduledLocal.value = localDateTime(props.existingVirtual.startsAt)
    } else {
      mode.value = 'now'
      const nextSlot = new Date(Math.ceil((Date.now() + 60_000) / 600_000) * 600_000)
      scheduledLocal.value = localDateTime(nextSlot.toISOString())
    }
  },
  { immediate: true },
)

async function submit() {
  if (submitting.value) return
  error.value = ''
  let startsAt: string | undefined
  if (mode.value === 'scheduled') {
    const parsed = new Date(scheduledLocal.value)
    if (!scheduledLocal.value || Number.isNaN(parsed.getTime())) {
      error.value = t('contest.virtual.invalidStart')
      return
    }
    if (parsed.getTime() < Date.now() - 30_000) {
      error.value = t('contest.virtual.startInPast')
      return
    }
    startsAt = parsed.toISOString()
  }
  submitting.value = true
  try {
    const result = props.existingVirtual
      ? await contestApi.updateVirtual(props.contest.id, props.existingVirtual.id, {
          startsAt: startsAt ?? new Date().toISOString(),
        })
      : await contestApi.createVirtual(
          props.contest.id,
          startsAt ? { startsAt } : {},
        )
    emit('started', result)
  } catch (err) {
    error.value = getApiErrorMessage(err)
  } finally {
    submitting.value = false
  }
}
</script>

<template>
  <div
    v-if="open"
    class="virtual-modal-backdrop"
    role="dialog"
    aria-modal="true"
    :aria-label="$t('contest.virtual.modalTitle')"
    @click.self="emit('close')"
  >
    <div class="card virtual-modal">
      <div class="virtual-modal-head">
        <h2>
          {{
            existingVirtual
              ? $t('contest.virtual.reschedule')
              : $t('contest.virtual.modalTitle')
          }}
        </h2>
        <button
          type="button"
          class="text-button"
          @click="emit('close')"
        >
          {{ $t('common.cancel') }}
        </button>
      </div>

      <p class="muted virtual-modal-hint">
        {{ $t('contest.virtual.hint', { duration: durationLabel }) }}
      </p>

      <div v-if="!existingVirtual" class="virtual-mode-group" role="radiogroup">
        <label class="virtual-mode-option" :class="{ active: mode === 'now' }">
          <input v-model="mode" type="radio" value="now" />
          <span>{{ $t('contest.virtual.startNow') }}</span>
        </label>
        <label
          class="virtual-mode-option"
          :class="{ active: mode === 'scheduled' }"
        >
          <input v-model="mode" type="radio" value="scheduled" />
          <span>{{ $t('contest.virtual.scheduleLater') }}</span>
        </label>
      </div>

      <label v-if="mode === 'scheduled'" class="virtual-field">
        <span>{{ $t('contest.virtual.scheduledStart') }}</span>
        <input
          v-model="scheduledLocal"
          type="datetime-local"
          :min="minLocalInput"
        />
      </label>

      <div class="virtual-preview">
        <span>{{ $t('contest.virtual.estimatedEnd') }}</span>
        <strong>{{ computedEndPreview }}</strong>
      </div>

      <p v-if="error" class="virtual-error" role="alert">{{ error }}</p>

      <div class="virtual-modal-actions">
        <button type="button" class="secondary" @click="emit('close')">
          {{ $t('common.cancel') }}
        </button>
        <button
          type="button"
          class="primary"
          :disabled="submitting"
          @click="submit"
        >
          {{
            submitting
              ? $t('common.loading')
              : existingVirtual
                ? $t('common.save')
                : mode === 'now'
                  ? $t('contest.virtual.confirmStart')
                  : $t('contest.virtual.confirmSchedule')
          }}
        </button>
      </div>
    </div>
  </div>
</template>

<style scoped>
.virtual-modal-backdrop {
  position: fixed;
  inset: 0;
  z-index: 60;
  display: grid;
  place-items: center;
  padding: 16px;
  background: rgb(0 0 0 / 52%);
}

.virtual-modal {
  width: min(100%, 440px);
  padding: 20px;
  display: grid;
  gap: 14px;
}

.virtual-modal-head {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 12px;
}

.virtual-modal-head h2 {
  margin: 0;
  font-size: 1.12rem;
}

.virtual-modal-hint {
  margin: 0;
  font-size: 0.9rem;
  line-height: 1.5;
}

.virtual-mode-group {
  display: grid;
  grid-template-columns: repeat(2, minmax(0, 1fr));
  gap: 8px;
}

.virtual-mode-option {
  display: flex;
  align-items: center;
  gap: 8px;
  padding: 10px 12px;
  border: 1px solid var(--border);
  border-radius: 8px;
  cursor: pointer;
  font-weight: 500;
}

.virtual-mode-option.active {
  border-color: var(--primary);
  background: color-mix(in srgb, var(--primary) 10%, transparent);
}

.virtual-field {
  display: grid;
  gap: 6px;
  font-size: 0.9rem;
}

.virtual-field input {
  min-height: 2.3rem;
  padding: 0.4rem 0.65rem;
  border: 1px solid var(--border);
  border-radius: 8px;
  background: var(--surface);
  color: var(--text);
}

.virtual-preview {
  display: flex;
  justify-content: space-between;
  align-items: center;
  gap: 10px;
  padding: 10px 12px;
  border-radius: 8px;
  background: var(--surface-2, color-mix(in srgb, var(--border) 25%, transparent));
  font-size: 0.88rem;
}

.virtual-error {
  margin: 0;
  color: var(--danger, #c33);
  font-size: 0.88rem;
}

.virtual-modal-actions {
  display: flex;
  justify-content: flex-end;
  gap: 10px;
}
</style>
