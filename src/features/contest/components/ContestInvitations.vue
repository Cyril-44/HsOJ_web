<script setup lang="ts">
import { onMounted, ref } from 'vue'
import { useI18n } from 'vue-i18n'
import { contestApi } from '../api'
import { localDateTime } from '../rules'
import type { ContestInvitation, ContestInvitationRevision } from '../types'
import { getApiErrorMessage } from '../../../shared/api/http'
import { notify } from '../../../shared/notifications/notifications'
import PaginationBar from '../../../shared/components/PaginationBar.vue'
import ReasonAction from '../../../shared/components/ReasonAction.vue'
import ConfirmDialog from '../../../shared/components/ConfirmDialog.vue'
const props = defineProps<{ contestId: string }>()
const { t } = useI18n()
const items = ref<ContestInvitation[]>([])
const page = ref(1),
  total = ref(0)
const history = ref<{
  invitation: ContestInvitation
  items: ContestInvitationRevision[]
  total: number
  page: number
}>()
const restoring = ref<ContestInvitationRevision>()
async function showHistory(item: ContestInvitation, target = 1) {
  error.value = ''
  try {
    const result = await contestApi.invitationHistory(
      props.contestId,
      item.id,
      target,
    )
    history.value = { invitation: item, ...result, page: target }
    restoring.value = undefined
  } catch (e) {
    error.value = getApiErrorMessage(e)
  }
}
async function restore(reason: string) {
  if (!history.value || !restoring.value || busy.value || !reason.trim()) return
  busy.value = true
  try {
    await contestApi.restoreInvitation(
      props.contestId,
      history.value.invitation.id,
      {
        revisionId: restoring.value.id,
        expectedRevision: history.value.invitation.revision,
        reason: reason.trim(),
      },
    )
    history.value = undefined
    restoring.value = undefined
    await load()
  } catch (e) {
    error.value = getApiErrorMessage(e)
  } finally {
    busy.value = false
  }
}
const loading = ref(false),
  busy = ref(false),
  error = ref('')
const password = ref(''),
  expires = ref(''),
  invitationForm = ref<HTMLFormElement>()
const editing = ref<ContestInvitation>()
function link(item: ContestInvitation) {
  return `${window.location.origin}/contests/invitations/${encodeURIComponent(item.id)}`
}
async function load(target = page.value) {
  page.value = target
  loading.value = true
  error.value = ''
  try {
    const result = await contestApi.invitations(props.contestId, target)
    items.value = result.items
    total.value = result.total
  } catch (e) {
    error.value = getApiErrorMessage(e)
  } finally {
    loading.value = false
  }
}
function edit(item?: ContestInvitation) {
  editing.value = item
  password.value = ''
  expires.value = item?.expiresAt ? localDateTime(item.expiresAt) : ''
}
async function save(submittedReason: string) {
  if (busy.value) return
  if (!invitationForm.value?.reportValidity()) return
  busy.value = true
  error.value = ''
  try {
    const payload = {
      password: password.value || undefined,
      expiresAt: expires.value ? new Date(expires.value).toISOString() : null,
      reason: submittedReason,
      expectedRevision: editing.value?.revision,
      disabled: editing.value?.disabled ?? false,
    }
    if (editing.value)
      await contestApi.updateInvitation(
        props.contestId,
        editing.value.id,
        payload,
      )
    else await contestApi.createInvitation(props.contestId, payload)
    edit()
    await load()
    notify(t('contest.access.saved'), 'success')
  } catch (e) {
    error.value = getApiErrorMessage(e)
  } finally {
    busy.value = false
  }
}
function requestRestore(revision: ContestInvitationRevision) {
  restoring.value = revision
}
async function toggle(item: ContestInvitation, submittedReason: string) {
  if (busy.value) return
  busy.value = true
  error.value = ''
  try {
    await contestApi.updateInvitation(props.contestId, item.id, {
      expectedRevision: item.revision,
      disabled: !item.disabled,
      expiresAt: item.expiresAt,
      reason: submittedReason,
    })
    await load()
  } catch (e) {
    error.value = getApiErrorMessage(e)
  } finally {
    busy.value = false
  }
}
async function copy(item: ContestInvitation) {
  try {
    await navigator.clipboard.writeText(link(item))
    notify(t('statement.copied'), 'success')
  } catch {
    error.value = t('contest.access.copyFailed')
  }
}
onMounted(() => load())
</script>

<template>
  <section class="invitations" :aria-busy="busy || loading">
    <p class="muted">
      {{ t('contest.access.inviteHint') }}
    </p>
    <p v-if="error" role="alert">
      {{ error }}
      <button class="secondary" :disabled="busy || loading" @click="load()">
        {{ t('common.retry') }}
      </button>
    </p>
    <form ref="invitationForm" class="invitation-form" @submit.prevent>
      <h3>
        {{
          t(
            editing
              ? 'contest.access.resetInvitation'
              : 'contest.access.newInvitation',
          )
        }}
      </h3>
      <label
        >{{ t('contest.access.password')
        }}<input
          v-model="password"
          type="password"
          autocomplete="new-password"
          :required="!editing"
          minlength="8"
          maxlength="72"
          :disabled="busy"
          :placeholder="
            t(
              editing
                ? 'contest.access.keepPassword'
                : 'contest.access.passwordHint',
            )
          "
      /></label>
      <label
        >{{ t('grants.expiresAt')
        }}<input v-model="expires" type="datetime-local" :disabled="busy"
      /></label>
      <div class="form-actions">
        <button
          v-if="editing"
          type="button"
          class="secondary"
          :disabled="busy"
          @click="edit()"
        >
          {{ t('common.cancel') }}</button
        ><ReasonAction
          :action-label="t(busy ? 'common.saving' : 'common.save')"
          :auto-reason="
            t(
              editing
                ? 'contest.access.resetInvitation'
                : 'contest.access.newInvitation',
            )
          "
          button-class="primary"
          :disabled="busy"
          @run="save"
        />
      </div>
    </form>
    <p v-if="loading">
      {{ t('common.loading') }}
    </p>
    <p v-else-if="!items.length" class="muted">
      {{ t('contest.access.noInvitations') }}
    </p>
    <div v-for="item in items" :key="item.id" class="invitation-row">
      <div class="invitation-info">
        <a :href="link(item)" target="_blank" rel="noopener"
          >{{ t('contest.access.invitationLink') }}
          <span class="mono">{{ item.id.slice(0, 8) }}</span></a
        ><small
          >{{
            t(
              item.disabled
                ? 'contest.access.disabled'
                : item.expiresAt && Date.parse(item.expiresAt) <= Date.now()
                  ? 'problemAccess.expired'
                  : 'contest.access.enabled',
            )
          }}
          ·
          {{
            item.expiresAt
              ? new Date(item.expiresAt).toLocaleString()
              : t('problemAccess.permanent')
          }}
          · #{{ item.revision }}</small
        >
      </div>
      <div class="row-actions">
        <button :disabled="busy" @click="copy(item)">
          {{ t('contest.access.copyLink') }}</button
        ><button :disabled="busy" @click="showHistory(item)">
          {{ t('problemScope.aclHistory') }}</button
        ><button :disabled="busy" @click="edit(item)">
          {{ t('contest.access.resetInvitation') }}</button
        ><ReasonAction
          :action-label="
            t(
              item.disabled
                ? 'contest.access.enable'
                : 'contest.access.disable',
            )
          "
          :auto-reason="
            t(
              item.disabled
                ? 'contest.access.enable'
                : 'contest.access.disable',
            )
          "
          :button-class="item.disabled ? 'secondary' : 'danger'"
          :disabled="busy"
          @run="toggle(item, $event)"
        />
      </div>
    </div>
    <PaginationBar
      :page="page"
      :pages="Math.max(1, Math.ceil(total / 20))"
      :disabled="busy || loading"
      @update:page="load"
    />
    <section v-if="history" class="invitation-history">
      <h3>
        {{ t('problemScope.aclHistory') }} ·
        {{ history.invitation.id.slice(0, 8) }}
      </h3>
      <div
        v-for="revision in history.items"
        :key="revision.id"
        class="history-revision"
      >
        <span
          >#{{ revision.revision }} · {{ revision.reason
          }}<small
            >{{ new Date(revision.createdAt).toLocaleString() }} ·
            {{
              t(
                revision.disabled
                  ? 'contest.access.disabled'
                  : 'contest.access.enabled',
              )
            }}</small
          ></span
        ><button
          class="secondary"
          :disabled="busy || revision.revision === history.invitation.revision"
          @click="requestRestore(revision)"
        >
          {{ t('common.restore') }}
        </button>
      </div>
      <PaginationBar
        :page="history.page"
        :pages="Math.max(1, Math.ceil(history.total / 20))"
        :disabled="busy"
        @update:page="showHistory(history!.invitation, $event)"
      />
      <div v-if="restoring" class="toggle-confirm">
        <p>
          {{
            t('contest.access.restoreHint', { revision: restoring.revision })
          }}
        </p>
        <button
          type="button"
          class="secondary"
          :disabled="busy"
          @click="restoring = undefined"
        >
          {{ t('common.cancel') }}</button
        ><ReasonAction
          :action-label="t('common.confirm')"
          :auto-reason="t('common.restore')"
          button-class="primary"
          :disabled="busy"
          @run="restore"
        />
      </div>
    </section>
  </section>
</template>

<style scoped>
.invitations {
  display: grid;
  gap: 14px;
}
.invitations p {
  margin: 0;
  line-height: 1.7;
}
.invitation-form {
  display: grid;
  grid-template-columns: 1fr 1fr;
  gap: 12px;
  padding: 12px 0;
  border-block: 1px solid var(--border);
}
.invitation-form h3 {
  grid-column: 1 / -1;
  margin: 0;
  font-size: 14px;
  font-weight: 600;
}
.invitation-form label {
  display: grid;
  gap: 6px;
  font-size: 13px;
}
.invitation-form input {
  width: 100%;
  min-width: 0;
  box-sizing: border-box;
  padding: 7px 9px;
  border-radius: 5px;
  font-size: 13px;
}
.form-actions,
.row-actions {
  display: flex;
  flex-wrap: wrap;
  justify-content: flex-end;
  gap: 8px;
}
.form-actions {
  grid-column: 1 / -1;
}
.invitation-row {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  justify-content: space-between;
  gap: 12px;
  border-bottom: 1px solid var(--border);
  padding: 10px 0;
}
.invitation-row:first-of-type {
  border-top: 1px solid var(--border);
}
.invitation-info {
  display: grid;
  gap: 5px;
}
.invitation-info small {
  color: var(--muted);
}
.row-actions button {
  padding: 5px 8px;
  border: 0;
  border-radius: 4px;
  background: color-mix(in srgb, var(--primary) 9%, transparent);
  color: var(--primary);
  font-size: 12px;
  cursor: pointer;
}
@media (max-width: 640px) {
  .invitation-form {
    grid-template-columns: minmax(0, 1fr);
  }
  .form-actions,
  .row-actions {
    justify-content: flex-start;
  }
  .invitation-info {
    min-width: 0;
    overflow-wrap: anywhere;
  }
}
.history-revision {
  display: flex;
  justify-content: space-between;
  align-items: center;
  padding: 8px 0;
  border-bottom: 1px solid var(--border);
  gap: 12px;
}
.history-revision small {
  display: block;
  color: var(--muted);
  margin-top: 4px;
}
</style>
