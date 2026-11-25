<script setup lang="ts">
import { computed, onBeforeUnmount, onMounted, ref, watch } from 'vue'
import { NSelect, NInputNumber, NDatePicker } from 'naive-ui'
import { useI18n } from 'vue-i18n'
import {
  admissionApi,
  type JoinRequest,
  type TeamInvitation,
  type Page,
} from './api'
import { teamApi } from '../team/api'
import { useWorkspace } from '../../shared/domain/useWorkspace'
import { useTeamStore } from '../../shared/domain/stores/team'
import { useAuthStore } from '../auth/stores/auth'
import { getApiErrorMessage } from '../../shared/api/http'
import { useNotificationMessage } from '../../shared/notifications/notifications'
import PaginationBar from '../../shared/components/PaginationBar.vue'
import ConfirmDialog from '../../shared/components/ConfirmDialog.vue'
import UserIdentity from '../../shared/components/UserIdentity.vue'
const { t } = useI18n(),
  auth = useAuthStore(),
  store = useTeamStore()
const emit = defineEmits<{ changed: [] }>()
const { teamId, teamRole, profile } = useWorkspace()
const canManage = computed(
  () =>
    auth.user?.role === 'admin' ||
    ['admin', 'super_admin', 'owner'].includes(teamRole.value),
)
const requests = ref<Page<JoinRequest>>(),
  invitations = ref<Page<TeamInvitation>>()
const policy = ref(profile.value?.joinType ?? 'closed'),
  status = ref('pending'),
  busy = ref(false),
  maxUses = ref(1),
  expires = ref<number | null>(Date.now() + 7 * 86400000)
const error = useNotificationMessage('error'),
  confirmation = ref<InstanceType<typeof ConfirmDialog>>()
const blockTarget = ref<JoinRequest>()
let disposed = false
onBeforeUnmount(() => {
  disposed = true
})
async function loadRequests(page = 1) {
  const next = await admissionApi.requests(teamId.value ?? '', page, status.value)
  if (!disposed) requests.value = next
}
async function loadInvitations(page = 1) {
  if (canManage.value) {
    const next = await admissionApi.invitations(teamId.value ?? '', page)
    if (!disposed) invitations.value = next
  }
}
async function run(action: () => Promise<unknown>) {
  if (busy.value) return
  busy.value = true
  try {
    await action()
    await Promise.all([loadRequests(), loadInvitations()])
    if (!disposed) emit('changed')
  } catch (cause) {
    if (!disposed) error.value = getApiErrorMessage(cause)
  } finally {
    if (!disposed) busy.value = false
  }
}
async function changePolicy() {
  const updated = await teamApi.updateSettings(teamId.value ?? '', {
    joinType: policy.value,
    reason: t('social.joinPolicy'),
  })
  store.putProfile(updated)
}
function decide(
  item: JoinRequest,
  decision: string,
  target?: HTMLElement | Event,
) {
  if (decision === 'blocked') {
    blockTarget.value = item
    confirmation.value?.show(target)
  } else void run(() => admissionApi.decide(teamId.value ?? '', item.id, decision))
}
function invitationLink(id: string) {
  return `${location.origin}/team-invitations/${id}`
}
onMounted(() => {
  void run(async () => undefined)
})
watch(
  () => profile.value?.joinType,
  (value) => {
    if (value) policy.value = value
  },
)
watch(canManage, (value) => {
  if (value) void run(async () => undefined)
})
</script>
<template>
  <section
    class="card team-admissions"
    :aria-busy="busy"
  >
    <div class="admission-heading">
      <h2>
        {{ $t('social.joinRequests') }}
        <span class="request-count">{{ requests?.total ?? 0 }}</span>
      </h2>
      <NSelect
        v-model:value="status"
        :disabled="busy"
        :aria-label="$t('social.requestStatus')"
        :options="
          ['pending', 'approved', 'rejected', 'blocked'].map((value) => ({
            value,
            label: t(`social.${value}`),
          }))
        "
        @update:value="run(() => loadRequests())"
      />
    </div>
    <div
      v-if="canManage"
      class="join-policy"
    >
      <label>{{ $t('social.joinPolicy') }}</label><NSelect
        v-model:value="policy"
        :aria-label="$t('social.joinPolicy')"
        :disabled="busy"
        :options="[
          { value: 'open', label: t('social.openJoin') },
          { value: 'invite', label: t('social.requestJoin') },
          { value: 'closed', label: t('social.closedJoin') },
        ]"
      /><button
        :disabled="busy"
        @click="run(changePolicy)"
      >
        {{ $t('common.save') }}
      </button>
    </div>
    <div
      v-for="item in requests?.items"
      :key="item.id"
      class="application-row"
    >
      <div>
        <UserIdentity
          :user-id="item.userId"
          :display-name="item.displayName"
          compact
        />
        <p v-if="item.message">
          {{ item.message }}
        </p>
        <time>{{ new Date(item.createdAt).toLocaleString() }}</time>
      </div>
      <div
        v-if="canManage && item.status === 'pending'"
        class="application-actions"
      >
        <button
          :disabled="busy"
          class="primary"
          @click="decide(item, 'approved')"
        >
          {{ $t('social.approve') }}
        </button><button
          :disabled="busy"
          @click="decide(item, 'rejected')"
        >
          {{ $t('social.rejectOnce') }}
        </button><button
          :disabled="busy"
          class="danger"
          @click="decide(item, 'blocked', $event)"
        >
          {{ $t('social.block') }}
        </button>
      </div>
    </div>
    <p
      v-if="requests && !requests.items.length"
      class="muted"
    >
      {{ $t('common.empty') }}
    </p>
    <PaginationBar
      v-if="requests"
      :page="requests.page"
      :pages="Math.ceil(requests.total / requests.pageSize)"
      :total="requests.total"
      @update:page="(page) => run(() => loadRequests(page))"
    />
    <details
      v-if="canManage"
      class="invitation-manager"
    >
      <summary>{{ $t('social.invitations') }}</summary>
      <form
        class="invitation-form"
        @submit.prevent="
          run(() =>
            admissionApi.saveInvitation(teamId!, {
              enabled: true,
              maxUses: maxUses,
              expiresAt: new Date(expires ?? 0).toISOString(),
            }),
          )
        "
      >
        <label>{{ $t('social.maxUses')
        }}<NInputNumber
          v-model:value="maxUses"
          :min="1"
          :max="10000"
          :disabled="busy"
        /></label><label>{{ $t('social.expires')
        }}<NDatePicker
          v-model:value="expires"
          type="datetime"
          :disabled="busy"
        /></label><button
          class="primary"
          :disabled="busy || !expires || !maxUses"
          type="submit"
        >
          {{ $t('social.createInvitation') }}
        </button>
      </form>
      <div
        v-for="item in invitations?.items"
        :key="item.id"
        class="invitation-row"
      >
        <a :href="invitationLink(item.id)">{{ invitationLink(item.id) }}</a><span>{{ item.uses }}/{{ item.maxUses }} ·
          {{ new Date(item.expiresAt).toLocaleString() }}</span><button
          :disabled="busy"
          @click="
            run(() =>
              admissionApi.saveInvitation(teamId!, {
                ...item,
                enabled: !item.enabled,
              }),
            )
          "
        >
          {{
            item.enabled
              ? $t('social.disableInvitation')
              : $t('social.enableInvitation')
          }}
        </button>
      </div>
      <PaginationBar
        v-if="invitations"
        :page="invitations.page"
        :pages="Math.ceil(invitations.total / invitations.pageSize)"
        :total="invitations.total"
        @update:page="(page) => run(() => loadInvitations(page))"
      />
    </details>
    <ConfirmDialog
      ref="confirmation"
      :title="$t('social.block')"
      :message="$t('social.blockConfirm')"
      @confirm="
        blockTarget &&
          run(() => admissionApi.decide(teamId!, blockTarget!.id, 'blocked'))
      "
    />
  </section>
</template>
<style scoped>
.team-admissions {
  display: flex;
  flex-direction: column;
  gap: 12px;
}
.admission-heading {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 12px;
}
.admission-heading h2 {
  font-size: 18px;
  margin: 0;
}
.admission-heading .n-select {
  width: 160px;
}
.request-count {
  font-size: 12px;
  color: var(--primary);
  padding: 2px 8px;
  background: var(--surface-muted);
  border-radius: 12px;
}
.join-policy,
.application-actions {
  display: flex;
  align-items: center;
  gap: 8px;
}
.join-policy .n-select {
  width: 180px;
}
.application-row {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 12px;
  padding: 10px 0;
  border-bottom: 1px solid var(--border);
}
.application-row p {
  margin: 3px 0;
  white-space: pre-wrap;
  overflow-wrap: anywhere;
}
.application-row time,
.invitation-row span {
  font-size: 12px;
  color: var(--muted);
}
.invitation-form {
  display: flex;
  align-items: end;
  flex-wrap: wrap;
  gap: 10px;
  margin: 12px 0;
}
.invitation-form label {
  display: flex;
  flex-direction: column;
  gap: 5px;
}
.invitation-row {
  display: grid;
  grid-template-columns: minmax(0, 1fr) auto;
  gap: 5px;
  padding: 10px 0;
  border-bottom: 1px solid var(--border);
}
.invitation-row a {
  overflow-wrap: anywhere;
}
.invitation-row span {
  grid-column: 1;
}
.invitation-row button {
  grid-column: 2;
  grid-row: 1/3;
}
.invitation-manager summary {
  cursor: pointer;
  color: var(--primary);
}
@media (max-width: 640px) {
  .application-row {
    align-items: flex-start;
    flex-direction: column;
  }
  .application-actions {
    flex-wrap: wrap;
  }
  .join-policy {
    flex-wrap: wrap;
  }
}
</style>
