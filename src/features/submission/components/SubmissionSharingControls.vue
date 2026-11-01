<script setup lang="ts">
import { onBeforeUnmount, ref } from 'vue'
import { NSwitch } from 'naive-ui'
import { isAxiosError } from 'axios'
import { submissionApi } from '../api'
import type { SubmissionSharing } from '../types'
import ConfirmDialog from '../../../shared/components/ConfirmDialog.vue'
import { getApiErrorMessage } from '../../../shared/api/http'
import { useNotificationMessage } from '../../../shared/notifications/notifications'

const props = defineProps<{ id: string; sharing?: SubmissionSharing }>()
const emit = defineEmits<{ change: [value: SubmissionSharing] }>()
const error = useNotificationMessage('error')
const busy = ref(false),
  loading = ref(false),
  historyOpen = ref(false)
const history = ref<SubmissionSharing[]>([])
const pendingRestore = ref<SubmissionSharing>()
const confirmation = ref<InstanceType<typeof ConfirmDialog>>()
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
async function save(
  isPublic: boolean,
  isOpenSource: boolean,
  restoreId?: string,
) {
  if (busy.value) return
  busy.value = true
  try {
    const expectedVersion = props.sharing?.version ?? 0
    const result = await submissionApi.updateSharing(
      props.id,
      restoreId
        ? { expectedVersion, restoreId }
        : { expectedVersion, isPublic, isOpenSource },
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
function restore(item: SubmissionSharing) {
  pendingRestore.value = item
  confirmation.value?.show()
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
        :disabled="busy || !sharing?.isPublic"
        :aria-disabled="busy || !sharing?.isPublic"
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
      <ol v-else>
        <li
          v-for="item in history"
          :key="item.id"
        >
          <div>
            <strong>#{{ item.version }} ·
              {{
                $t(
                  item.isPublic
                    ? 'submission.sharing.public'
                    : 'submission.sharing.private',
                )
              }}</strong><small>{{
              item.isOpenSource
                ? $t('problemSubmit.openSource')
                : $t('submission.sharing.closedSource')
            }}</small><time :datetime="item.createdAt">{{
              new Date(item.createdAt).toLocaleString()
            }}</time>
          </div>
          <button
            type="button"
            :disabled="busy || item.id === sharing?.id"
            @click="restore(item)"
          >
            {{ $t('common.restore') }}
          </button>
        </li>
      </ol>
    </details>
    <ConfirmDialog
      ref="confirmation"
      :title="$t('submission.sharing.restore')"
      :message="$t('submission.sharing.restoreConfirm')"
      @confirm="pendingRestore && save(false, false, pendingRestore.id)"
    />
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
small {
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
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 8px;
  padding: 10px 0;
  border-bottom: 1px solid var(--border);
  font-size: 12px;
}
li div {
  display: flex;
  flex-direction: column;
  gap: 2px;
}
li button {
  padding: 4px 6px;
  border: 0;
  color: var(--primary);
  background: transparent;
  cursor: pointer;
  font: inherit;
}
li button:disabled {
  opacity: 0.4;
  cursor: default;
}
</style>
