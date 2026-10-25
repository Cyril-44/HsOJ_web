<script setup lang="ts">
import { onBeforeUnmount, ref } from 'vue'
import { useI18n } from 'vue-i18n'
import {
  createIdempotencyKey,
  getApiErrorMessage,
} from '../../../shared/api/http'
import { domainApi } from '../../../shared/domain/api'
import {
  GLOBAL_DOMAIN_ID,
  type DomainProfile,
  type HomeCountdown,
} from '../../../shared/domain/types'
import MarkdownEditor from '../../../shared/components/MarkdownEditor.vue'

const props = defineProps<{ profile: DomainProfile }>()
const emit = defineEmits<{ saved: [profile: DomainProfile] }>()
const { t } = useI18n()
const dialog = ref<HTMLDialogElement>()
const description = ref('')
const events = ref<HomeCountdown[]>([])
const saving = ref(false)
const error = ref('')

function show() {
  description.value = props.profile.description ?? ''
  events.value = (props.profile.countdowns ?? []).map((event) => ({ ...event }))
  error.value = ''
  dialog.value?.showModal()
}

function addEvent() {
  events.value.push({ id: createIdempotencyKey(), name: '', date: '' })
}

async function save() {
  if (saving.value) return
  saving.value = true
  error.value = ''
  try {
    const updated = await domainApi.updateProfile(GLOBAL_DOMAIN_ID, {
      description: description.value,
      countdowns: events.value.map((event) => ({
        ...event,
        name: event.name.trim(),
      })),
      reason: t('home.saveReason'),
    })
    emit('saved', updated)
    dialog.value?.close()
  } catch (cause) {
    error.value = getApiErrorMessage(cause)
  } finally {
    saving.value = false
  }
}

function cancel(event: Event) {
  if (saving.value) event.preventDefault()
}

onBeforeUnmount(() => dialog.value?.close())
defineExpose({ show })
</script>

<template>
  <dialog
    ref="dialog"
    class="home-edit-dialog"
    aria-labelledby="home-edit-title"
    @cancel="cancel"
  >
    <form @submit.prevent="save">
      <header class="home-edit-heading">
        <h2 id="home-edit-title">
          {{ $t('home.edit') }}
        </h2>
      </header>
      <fieldset
        :disabled="saving"
        class="home-edit-fields"
      >
        <section class="home-edit-intro">
          <h3>{{ $t('home.intro') }}</h3>
          <MarkdownEditor v-model="description" />
        </section>
        <section class="home-edit-events">
          <div class="home-edit-event-heading">
            <h3>{{ $t('home.countdown') }}</h3>
            <button
              type="button"
              class="secondary"
              :disabled="events.length >= 20"
              @click="addEvent"
            >
              {{ $t('home.addEvent') }}
            </button>
          </div>
          <p
            v-if="!events.length"
            class="muted"
          >
            {{ $t('home.noEvents') }}
          </p>
          <div
            v-for="(event, index) in events"
            :key="event.id"
            class="home-event-fields"
          >
            <label>
              <span>{{ $t('home.eventName') }}</span>
              <input
                v-model="event.name"
                required
                maxlength="100"
                :pattern="'.*\\S.*'"
                :aria-label="$t('home.eventName')"
                :placeholder="$t('home.eventPlaceholder')"
              >
            </label>
            <label>
              <span>{{ $t('home.eventDate') }}</span>
              <input
                v-model="event.date"
                type="date"
                required
                min="0001-01-01"
                max="9999-12-31"
                :aria-label="$t('home.eventDate')"
              >
            </label>
            <button
              type="button"
              class="home-event-remove"
              :aria-label="$t('home.removeEvent', { index: index + 1 })"
              @click="events.splice(index, 1)"
            >
              {{ $t('common.delete') }}
            </button>
          </div>
        </section>
      </fieldset>
      <p
        v-if="error"
        class="error-message"
        role="alert"
      >
        {{ error }}
      </p>
      <footer class="home-edit-actions">
        <button
          type="button"
          class="secondary"
          :disabled="saving"
          @click="dialog?.close()"
        >
          {{ $t('common.cancel') }}
        </button>
        <button
          type="submit"
          class="primary"
          :disabled="saving"
        >
          {{ saving ? $t('common.loading') : $t('common.save') }}
        </button>
      </footer>
    </form>
  </dialog>
</template>

<style scoped>
.home-edit-dialog {
  width: min(850px, calc(100vw - 32px));
  max-height: calc(100dvh - 48px);
  padding: 0;
  border: 1px solid var(--border);
  border-radius: 14px;
  background: var(--surface);
  color: var(--text);
  box-shadow: 0 24px 80px #0006;
}
.home-edit-dialog::backdrop {
  background: rgb(0 0 0 / 65%);
}
.home-edit-dialog form {
  padding: 24px;
}
.home-edit-heading h2 {
  margin: 0 0 24px;
  font-size: 1.2rem;
}
.home-edit-fields {
  display: grid;
  grid-template-columns: minmax(0, 1fr);
  gap: 28px;
  border: 0;
  padding: 0;
  margin: 0;
  min-width: 0;
}
.home-edit-fields > section {
  min-width: 0;
}
.home-edit-fields h3 {
  margin: 0 0 14px;
  font-size: 0.95rem;
  font-weight: 600;
}
.home-edit-event-heading {
  display: flex;
  justify-content: space-between;
  align-items: center;
  gap: 12px;
  margin-bottom: 12px;
}
.home-edit-event-heading h3 {
  margin: 0;
}
.home-event-fields {
  display: grid;
  grid-template-columns: minmax(0, 1fr) minmax(155px, 0.6fr) auto;
  align-items: end;
  gap: 12px;
  margin-top: 12px;
}
.home-event-fields label {
  display: grid;
  gap: 7px;
  min-width: 0;
  color: var(--muted);
  font-size: 0.85rem;
}
.home-event-fields input {
  width: 100%;
  min-width: 0;
  padding: 9px 10px;
  border: 1px solid var(--border);
  border-radius: 6px;
  color: var(--text);
  background: var(--surface-raised);
}
.home-event-fields input:user-invalid {
  border-color: #dc3545;
}
.home-event-remove {
  padding: 10px 4px;
  border: 0;
  background: transparent;
  color: #d54b5a;
  cursor: pointer;
}
.home-edit-actions {
  display: flex;
  justify-content: flex-end;
  gap: 10px;
  margin-top: 28px;
  padding-top: 18px;
  border-top: 1px solid var(--border);
}
@media (max-width: 560px) {
  .home-edit-dialog form {
    padding: 18px;
  }
  .home-event-fields {
    grid-template-columns: minmax(0, 1fr) auto;
  }
  .home-event-fields label:first-child {
    grid-column: 1 / -1;
  }
}
</style>
