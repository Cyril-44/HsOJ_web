<script setup lang="ts">
import { onBeforeUnmount, ref } from 'vue'
import { NSwitch } from 'naive-ui'
import { isAxiosError } from 'axios'
import { submissionApi } from '../api'
import type { SubmissionSharing } from '../types'
import { getApiErrorMessage } from '../../../shared/api/http'
import { useNotificationMessage } from '../../../shared/notifications/notifications'

const props = defineProps<{ id: string; sharing?: SubmissionSharing }>()
const emit = defineEmits<{ change: [value: SubmissionSharing] }>()
const error = useNotificationMessage('error')
const busy = ref(false),
  loading = ref(false),
  historyOpen = ref(false)
const history = ref<SubmissionSharing[]>([])
let disposed = false
onBeforeUnmount(() => {
  disposed = true
})

async function loadHistory() {
  loading.value = true
  try {
    const result = await submissionApi.sharingHistory(props.id)
    if (!disposed) history.value = result.items
    return result.items
  } catch (cause) {
    if (!disposed) error.value = getApiErrorMessage(cause)
  } finally {
    if (!disposed) loading.value = false
  }
}
async function save(isPublic: boolean, isOpenSource: boolean) {
  if (busy.value) return
  busy.value = true
  try {
    const expectedVersion = props.sharing?.version ?? 0
    const result = await submissionApi.updateSharing(
      props.id,
      { expectedVersion, isPublic, isOpenSource },
    )
    if (disposed) return
    emit('change', result)
    if (historyOpen.value) await loadHistory()
  } catch (cause) {
    if (!disposed) {
      error.value = getApiErrorMessage(cause)
      // Fetch only sharing state after a conflict; never reload judging or code.
      if (isAxiosError(cause) && cause.response?.status === 409) {
        const latest = await loadHistory()
        if (!disposed && latest?.[0]) emit('change', latest[0])
      }
    }
  } finally {
    if (!disposed) busy.value = false
  }
}
function toggleHistory(event: Event) {
  historyOpen.value = (event.target as HTMLDetailsElement).open
  if (historyOpen.value) void loadHistory()
}
</script>

<template>
  <section
    class="sharing-controls"
    :aria-busy="busy"
  >
    <h3>{{ $t('submission.sharing.title') }}</h3>
    <label class="sharing-option">
      <span>{{ $t('submission.sharing.public') }}</span>
      <NSwitch
        :value="sharing?.isPublic ?? false"
        :disabled="busy"
        :aria-disabled="busy"
        :aria-label="$t('submission.sharing.public')"
        @update:value="save($event, $event && (sharing?.isOpenSource ?? false))"
      />
    </label>
    <label class="sharing-option">
      <span>{{ $t('problemSubmit.openSource') }}</span>
      <NSwitch
        :value="sharing?.isOpenSource ?? false"
        :disabled="busy"
        :aria-disabled="busy"
        :aria-label="$t('problemSubmit.openSource')"
        @update:value="save(true, $event)"
      />
    </label>
    <p class="sharing-description">
      {{ $t('submission.sharing.audience') }}
    </p>
    <details @toggle="toggleHistory">
      <summary>{{ $t('submission.sharing.history') }}</summary>
      <p
        v-if="loading"
        role="status"
      >
        {{ $t('common.loading') }}
      </p>
      <ol
        v-else
        class="sharing-history"
      >
        <li
          v-for="item in history"
          :key="item.id"
        >
          <span class="history-version mono">#{{ item.version }}</span>
          <span>{{
            $t(
              item.isPublic
                ? 'submission.sharing.publicRecord'
                : 'submission.sharing.private',
            )
          }} · {{
            item.isOpenSource
              ? $t('submission.sharing.openSource')
              : $t('submission.sharing.closedSource')
          }}</span>
          <time :datetime="item.createdAt">{{
            new Date(item.createdAt).toLocaleString()
          }}</time>
        </li>
      </ol>
    </details>
  </section>
</template>

<style scoped>
.sharing-controls {
  border-top: 1px solid var(--border);
  padding-top: 18px;
}
h3 {
  margin: 0 0 14px;
  font-size: 14px;
}
.sharing-option {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 12px;
  margin: 12px 0;
  font-size: 14px;
}
.sharing-description,
time,
.history-version {
  color: var(--muted);
  font-size: 12px;
  line-height: 1.7;
}
summary {
  color: var(--primary);
  cursor: pointer;
  font-size: 13px;
}
ol {
  padding: 0;
  list-style: none;
  max-height: 260px;
  overflow-y: auto;
}
li {
  display: grid;
  grid-template-columns: auto minmax(0, 1fr);
  align-items: center;
  gap: 0 8px;
  padding: 4px 0;
  border-bottom: 1px solid var(--border);
  font-size: 12px;
}
time {
  grid-column: 1 / -1;
  font-size: 11px;
  font-variant-numeric: tabular-nums;
}
</style>
