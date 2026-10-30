<script setup lang="ts">
import { computed, nextTick, onBeforeUnmount, onMounted, ref, watch } from 'vue'
import { NSelect } from 'naive-ui'
import { useI18n } from 'vue-i18n'
import { problemApi } from '../api'
import type { BatchProblemGrants, ProblemGrant } from '../types'
import { contestApi } from '../../contest/api'
type ResourceGrant = Omit<ProblemGrant, 'problemId'>
import { domainApi } from '../../../shared/domain/api'
import { useAuthStore } from '../../auth/stores/auth'
import { getApiErrorMessage } from '../../../shared/api/http'
import { notify } from '../../../shared/notifications/notifications'
import { useUserNames } from '../../../shared/user-names/useUserNames'
import GrantSubjectPicker, {
  type GrantSubjectOption,
} from './GrantSubjectPicker.vue'
import ProblemGrantTable from './ProblemGrantTable.vue'
import ACLHistoryDialog from './ACLHistoryDialog.vue'

const props = defineProps<{
  slug: string
  ownerId: string
  resource?: 'problem' | 'contest'
}>()
const emit = defineEmits<{ updated: [] }>()
const client = computed(() =>
  props.resource === 'contest'
    ? { grants: contestApi.acl, batchGrants: contestApi.batchACL }
    : problemApi,
)
const rootDomain = '00000000-0000-0000-0000-000000000000'
const { t } = useI18n()
const auth = useAuthStore()
const { names, resolve } = useUserNames()
const grants = ref<ResourceGrant[]>([])
const revision = ref(0)
const loading = ref(false)
const loaded = ref(false)
const saving = ref(false)
const error = ref('')
const historyOpen = ref(false)
const adding = ref(false)
const targetKind = ref<'user' | 'domain'>('user')
const people = ref<GrantSubjectOption[]>([])
const teams = ref<GrantSubjectOption[]>([])
const teamNames = ref(new Map<string, string>())
const pickedNames = ref(new Map<string, string>())
const resolvingTeams = new Set<string>()
const permissions = ref<('view' | 'edit')[]>(['view'])
const effect = ref<'allow' | 'deny'>('allow')
const domainRoles = ref<string[]>([])
const expiresAt = ref('')
const reason = ref('')
const selectedIds = ref<string[]>([])
const now = ref(Date.now())
let timer: ReturnType<typeof setInterval> | undefined
let loadGeneration = 0
let mounted = true
const userRules = computed(() =>
  grants.value.filter((item) => item.subjectKind === 'user'),
)
const teamRules = computed(() =>
  grants.value.filter(
    (item) => item.subjectKind === 'domain' && item.subjectId !== rootDomain,
  ),
)
const globalRules = computed(() =>
  grants.value.filter(
    (item) => item.subjectKind === 'domain' && item.subjectId === rootDomain,
  ),
)
const active = (item: ResourceGrant) =>
  !item.expiresAt || Date.parse(item.expiresAt) > now.value
const globalViewDenied = computed(() =>
  globalRules.value.some(
    (item) =>
      active(item) && item.effect === 'deny' && item.permission === 'view',
  ),
)
const sitewide = computed(
  () =>
    !globalViewDenied.value &&
    globalRules.value.some((item) => active(item) && item.effect === 'allow'),
)
const personalCount = computed(
  () =>
    new Set(
      userRules.value
        .filter((item) => active(item) && item.effect === 'allow')
        .map((item) => item.subjectId),
    ).size,
)
const teamCount = computed(
  () =>
    new Set(
      teamRules.value
        .filter((item) => active(item) && item.effect === 'allow')
        .map((item) => item.subjectId),
    ).size,
)
const denialCount = computed(
  () =>
    grants.value.filter((item) => active(item) && item.effect === 'deny')
      .length,
)
const scopeLabel = computed(() =>
  t(
    globalViewDenied.value
      ? 'problemAccess.blocked'
      : sitewide.value
        ? 'problemScope.public'
        : personalCount.value || teamCount.value
          ? 'problemAccess.directed'
          : 'problemScope.private',
  ),
)
const ownerName = computed(() =>
  props.ownerId === auth.user?.id
    ? auth.user.displayName
    : names.value.get(props.ownerId) || props.ownerId.slice(0, 8),
)
const userNames = computed(
  () =>
    new Map(
      [...names.value.entries()]
        .filter(
          (entry): entry is [string, string] => typeof entry[1] === 'string',
        )
        .concat([...pickedNames.value]),
    ),
)
const picked = computed({
  get: () => (targetKind.value === 'user' ? people.value : teams.value),
  set: (items: GrantSubjectOption[]) => {
    if (targetKind.value === 'user') people.value = items
    else teams.value = items
  },
})
const subjects = computed(() => [
  ...people.value.map((item) => ({ kind: 'user' as const, id: item.id })),
  ...teams.value.map((item) => ({ kind: 'domain' as const, id: item.id })),
])
const validExpiry = computed(
  () =>
    !expiresAt.value ||
    (Number.isFinite(Date.parse(expiresAt.value)) &&
      Date.parse(expiresAt.value) > now.value),
)
const ready = computed(
  () =>
    loaded.value &&
    !loading.value &&
    !saving.value &&
    subjects.value.length > 0 &&
    subjects.value.length <= 100 &&
    permissions.value.length > 0 &&
    validExpiry.value &&
    !!reason.value.trim(),
)
const disabled = computed(() => saving.value || loading.value || !loaded.value)

function rememberSubjects(items: GrantSubjectOption[]) {
  if (targetKind.value === 'domain')
    teamNames.value = new Map([
      ...teamNames.value,
      ...items.map((item) => [item.id, item.label] as const),
    ])
  else
    pickedNames.value = new Map([
      ...pickedNames.value,
      ...items.map((item) => [item.id, item.label] as const),
    ])
}
async function resolveTeam(id: string) {
  if (teamNames.value.has(id) || resolvingTeams.has(id)) return
  resolvingTeams.add(id)
  try {
    const result = await domainApi.profile(id)
    if (mounted && result.name)
      teamNames.value = new Map([...teamNames.value, [id, result.name]])
  } catch {
    /* Deleted or inaccessible subjects retain their immutable ID. */
  } finally {
    resolvingTeams.delete(id)
  }
}
function apply(result: { revision: number; items: ResourceGrant[] }) {
  grants.value = result.items
  revision.value = result.revision
  now.value = Date.now()
  selectedIds.value = selectedIds.value.filter((id) =>
    grants.value.some((item) => item.id === id),
  )
  for (const item of grants.value) {
    if (item.subjectKind === 'user' && !pickedNames.value.has(item.subjectId))
      resolve(item.subjectId)
    else if (item.subjectKind === 'domain' && item.subjectId !== rootDomain)
      void resolveTeam(item.subjectId)
  }
}
async function load() {
  const run = ++loadGeneration
  const slug = props.slug
  loading.value = true
  error.value = ''
  try {
    const result = await client.value.grants(slug)
    if (run !== loadGeneration || !mounted) return
    apply(result)
    loaded.value = true
  } catch (e) {
    if (run === loadGeneration && mounted) error.value = getApiErrorMessage(e)
  } finally {
    if (run === loadGeneration && mounted) loading.value = false
  }
}
async function save() {
  if (!ready.value) return
  saving.value = true
  error.value = ''
  const slug = props.slug
  try {
    const result = await client.value.batchGrants(slug, {
      expectedRevision: revision.value,
      subjects: subjects.value,
      permissions: [...permissions.value],
      domainRoles: teams.value.length ? [...domainRoles.value] : [],
      effect: effect.value,
      expiresAt: expiresAt.value
        ? new Date(expiresAt.value).toISOString()
        : null,
      reason: reason.value.trim(),
    })
    if (!mounted || slug !== props.slug) return
    apply(result)
    emit('updated')
    people.value = []
    teams.value = []
    reason.value = ''
    adding.value = false
    notify(t('workspaceUpdates.grantsSaved'), 'success')
  } catch (e) {
    if (mounted && slug === props.slug) error.value = getApiErrorMessage(e)
  } finally {
    if (mounted && slug === props.slug) saving.value = false
  }
}

type PendingAction =
  | { kind: 'scope'; enabled: boolean; version: number }
  | { kind: 'revoke'; ids: string[]; version: number }
const pending = ref<PendingAction | null>(null)
const actionDialog = ref<HTMLDialogElement | null>(null)
const actionReason = ref('')
const actionError = ref('')
const actionTitle = computed(() =>
  pending.value?.kind === 'scope'
    ? t(
        pending.value.enabled
          ? 'problemAccess.enablePublic'
          : 'problemAccess.disablePublic',
      )
    : t('grants.batchDelete', { count: pending.value?.ids.length ?? 0 }),
)
async function requestAction(action: PendingAction) {
  if (disabled.value) return
  pending.value = action
  actionReason.value = ''
  actionError.value = ''
  await nextTick()
  actionDialog.value?.showModal()
}
function requestScope() {
  void requestAction({
    kind: 'scope',
    enabled: !sitewide.value,
    version: revision.value,
  })
}
function requestRevoke(ids: string[]) {
  if (ids.length > 0 && ids.length <= 200)
    void requestAction({
      kind: 'revoke',
      ids: [...ids],
      version: revision.value,
    })
}
function closeAction() {
  if (saving.value) return
  actionDialog.value?.close()
  pending.value = null
}
async function retryAction() {
  await load()
  if (!error.value && pending.value) {
    pending.value.version = revision.value
    actionError.value = ''
  }
}
async function confirmAction() {
  const action = pending.value
  if (!action || !actionReason.value.trim() || disabled.value) return
  saving.value = true
  actionError.value = ''
  const slug = props.slug
  try {
    const payload: BatchProblemGrants = {
      expectedRevision: action.version,
      reason: actionReason.value.trim(),
    }
    if (action.kind === 'revoke') payload.revokeIds = action.ids
    else if (action.enabled) {
      payload.subjects = [{ kind: 'domain', id: rootDomain }]
      payload.permissions = ['view']
      payload.effect = 'allow'
      payload.expiresAt = null
    } else {
      payload.revokeIds = globalRules.value
        .filter((item) => active(item) && item.effect === 'allow')
        .map((item) => item.id)
      if (!payload.revokeIds.length) {
        saving.value = false
        closeAction()
        return
      }
    }
    const result = await client.value.batchGrants(slug, payload)
    if (!mounted || slug !== props.slug) return
    apply(result)
    emit('updated')
    saving.value = false
    closeAction()
    notify(t('workspaceUpdates.grantsSaved'), 'success')
  } catch (e) {
    if (mounted && slug === props.slug)
      actionError.value = getApiErrorMessage(e)
  } finally {
    if (mounted && slug === props.slug) saving.value = false
  }
}
watch(
  () => props.ownerId,
  (id) => {
    if (id !== auth.user?.id) resolve(id)
  },
  { immediate: true },
)
watch(
  () => props.slug,
  () => {
    loadGeneration++
    grants.value = []
    loaded.value = false
    saving.value = false
    people.value = []
    teams.value = []
    selectedIds.value = []
    adding.value = false
    closeAction()
    void load()
  },
)
onMounted(() => {
  void load()
  timer = setInterval(() => {
    now.value = Date.now()
  }, 30_000)
})
onBeforeUnmount(() => {
  mounted = false
  loadGeneration++
  clearInterval(timer)
  actionDialog.value?.close()
})
async function changeScope() {
  if (!loaded.value) await load()
  requestScope()
}
defineExpose({ reload: load, changeScope })
</script>

<template>
  <section
    class="problem-grants-panel"
    :aria-busy="saving || loading"
  >
    <div class="access-overview">
      <div class="owner-summary">
        <span
          class="owner-avatar"
          aria-hidden="true"
        >{{
          ownerName.slice(0, 1)
        }}</span>
        <div>
          <span class="summary-label">{{
                                        t(
                                          resource === 'contest'
                                            ? 'contest.access.owner'
                                            : 'problemAccess.owner',
                                        )
                                      }}
            <span class="immutable-label">{{
              t('problemAccess.immutable')
            }}</span></span><strong :title="ownerId">{{ ownerName }}</strong>
        </div>
      </div>
      <div class="scope-summary">
        <span class="summary-label">{{ t('problemAccess.scope') }}</span><strong>{{ loaded ? scopeLabel : '—' }}</strong>
      </div>
      <button
        type="button"
        class="sitewide-button"
        :aria-pressed="sitewide"
        :disabled="disabled"
        @click="requestScope"
      >
        <span aria-hidden="true">{{ sitewide ? '✓' : '＋' }}</span>
        {{ t('problemAccess.sitewide') }}
      </button>
      <div
        v-if="loaded"
        class="collaboration-summary"
      >
        <span>{{
          t('problemAccess.peopleCount', { count: personalCount })
        }}</span><span>{{ t('problemAccess.teamsCount', { count: teamCount }) }}</span><span
          v-if="denialCount"
          class="denial-note"
        >{{
          t('problemAccess.denialsCount', { count: denialCount })
        }}</span>
      </div>
    </div>
    <p class="access-hint">
      {{ t('problemAccess.accessHint') }}
    </p>
    <div
      v-if="globalRules.length"
      class="global-rules"
    >
      <span>{{ t('problemAccess.siteRules') }}</span><span
        v-for="item in globalRules"
        :key="item.id"
        class="global-rule"
        :title="
          item.expiresAt
            ? new Date(item.expiresAt).toLocaleString()
            : t('problemAccess.permanent')
        "
        :class="{ 'expired-rule': !active(item) }"
      >{{
        t(
          item.permission === 'edit'
            ? 'workspaceUpdates.edit'
            : 'workspaceUpdates.view',
        )
      }}
        ·
        {{
          t(item.effect === 'allow' ? 'permissions.allow' : 'permissions.deny')
        }}<small v-if="!active(item)">{{ t('problemAccess.expired') }}</small><button
          type="button"
          :disabled="disabled"
          :aria-label="t('problemAccess.revokeSiteRule')"
          @click="requestRevoke([item.id])"
        >
          ×
        </button></span>
    </div>
    <p
      v-if="error"
      role="alert"
      class="error-text"
    >
      {{ error }}
      <button
        type="button"
        class="small-button"
        :disabled="loading || saving"
        @click="load"
      >
        {{ t('common.retry') }}
      </button>
    </p>
    <div class="grants-toolbar">
      <button
        type="button"
        class="primary add-rule-toggle"
        :aria-expanded="adding"
        aria-controls="grant-rule-form"
        :disabled="disabled"
        @click="adding = !adding"
      >
        <span aria-hidden="true">＋</span>{{ t('problemAccess.addRule')
        }}<span
          class="caret"
          :class="{ expanded: adding }"
          aria-hidden="true"
        >⌄</span>
      </button>
      <span
        v-if="selectedIds.length"
        class="selected-count"
      >{{
        t('grants.selectedCount', { count: selectedIds.length })
      }}</span>
      <button
        v-if="selectedIds.length"
        type="button"
        class="revoke-selected"
        :disabled="disabled || selectedIds.length > 200"
        @click="requestRevoke(selectedIds)"
      >
        {{ t('grants.batchDelete', { count: selectedIds.length }) }}
      </button>
      <button
        type="button"
        class="secondary history-button"
        :disabled="saving"
        @click="historyOpen = true"
      >
        {{ t('problemScope.aclHistory') }}
      </button>
    </div>
    <form
      v-if="adding"
      id="grant-rule-form"
      class="grants-form"
      @submit.prevent="save"
    >
      <fieldset :disabled="saving">
        <div class="rule-target-row">
          <label>{{ t('problemAccess.ruleType')
          }}<select v-model="targetKind">
            <option value="user">{{ t('workspaceUpdates.people') }}</option>
            <option value="domain">{{ t('workspaceUpdates.teams') }}</option>
          </select></label>
          <div class="target-picker">
            <GrantSubjectPicker
              :key="targetKind"
              v-model="picked"
              :kind="targetKind"
              @resolved="rememberSubjects"
            />
          </div>
        </div>
        <div
          v-if="subjects.length"
          class="target-summary"
        >
          {{
            t('problemAccess.selectedTargets', {
              people: people.length,
              teams: teams.length,
            })
          }}
        </div>
        <div class="rule-options">
          <div class="permission-options">
            <span>{{ t('grants.permission') }}</span><label><input
              v-model="permissions"
              type="checkbox"
              value="view"
            >{{
              t('workspaceUpdates.view')
            }}</label><label><input
              v-model="permissions"
              type="checkbox"
              value="edit"
            >{{
              t('workspaceUpdates.edit')
            }}</label>
          </div>
          <label>{{ t('grants.effect')
          }}<select v-model="effect">
            <option value="allow">{{ t('permissions.allow') }}</option>
            <option value="deny">{{ t('permissions.deny') }}</option>
          </select></label>
          <label>{{ t('grants.expiresAt')
          }}<input
            v-model="expiresAt"
            type="datetime-local"
          ></label>
        </div>
        <label
          v-if="teams.length"
          class="domain-role-field"
        >{{ t('problemScope.domainRoles')
        }}<NSelect
          v-model:value="domainRoles"
          multiple
          :disabled="saving"
          :options="
            ['member', 'admin', 'super_admin', 'owner'].map((value) => ({
              value,
              label: t(`role.${value}`),
            }))
          "
        /></label>
        <p
          v-if="!validExpiry"
          class="error-text"
        >
          {{ t('problemAccess.invalidExpiry') }}
        </p>
        <label class="reason-field">{{ t('grants.reason')
        }}<input
          v-model="reason"
          maxlength="2048"
          required
          :placeholder="t('problemAccess.reasonPlaceholder')"
        ></label>
        <div class="form-actions">
          <span class="muted">{{
            t('workspaceUpdates.targetCount', { count: subjects.length })
          }}</span><button
            type="button"
            class="secondary"
            @click="adding = false"
          >
            {{ t('common.cancel') }}
          </button><button
            type="submit"
            class="primary"
            :disabled="!ready"
          >
            {{ t('permissions.apply') }}
          </button>
        </div>
      </fieldset>
    </form>
    <p
      v-if="loading && !loaded"
      class="muted"
    >
      {{ t('common.loading') }}
    </p>
    <div
      v-if="loaded"
      class="grant-tables"
    >
      <ProblemGrantTable
        v-model:selected="selectedIds"
        :title="t('problemAccess.peopleRules')"
        :grants="userRules"
        :labels="userNames"
        :disabled="disabled"
        :now="now"
        @revoke="requestRevoke"
      />
      <ProblemGrantTable
        v-model:selected="selectedIds"
        :title="t('problemAccess.teamRules')"
        :grants="teamRules"
        :labels="teamNames"
        :disabled="disabled"
        :now="now"
        @revoke="requestRevoke"
      />
    </div>
    <ACLHistoryDialog
      :open="historyOpen"
      :slug="slug"
      :history="resource === 'contest' ? contestApi.aclHistory : undefined"
      :detail="resource === 'contest' ? contestApi.aclHistoryDetail : undefined"
      @close="historyOpen = false"
    />
    <dialog
      v-if="pending"
      ref="actionDialog"
      class="access-action-dialog"
      :aria-label="actionTitle"
      @cancel.prevent="closeAction"
    >
      <form @submit.prevent="confirmAction">
        <h3>{{ actionTitle }}</h3>
        <p>
          {{
            t(
              pending.kind === 'scope'
                ? pending.enabled
                  ? 'problemAccess.enableHint'
                  : 'problemAccess.disableHint'
                : 'workspaceUpdates.revokeConfirm',
            )
          }}
        </p>
        <p
          v-if="pending.kind === 'scope' && pending.enabled && globalViewDenied"
          class="denial-note"
        >
          {{ t('problemAccess.replaceGlobalDeny') }}
        </p>
        <p
          v-if="actionError"
          role="alert"
          class="error-text"
        >
          {{ actionError }}
          <button
            type="button"
            class="small-button"
            :disabled="saving || loading"
            @click="retryAction"
          >
            {{ t('problemAccess.refreshRules') }}
          </button>
        </p>
        <label>{{ t('grants.reason')
        }}<input
          v-model="actionReason"
          maxlength="2048"
          :disabled="saving"
          :placeholder="t('problemAccess.reasonPlaceholder')"
          required
          autofocus
        ></label>
        <footer>
          <button
            type="button"
            class="secondary"
            :disabled="saving"
            @click="closeAction"
          >
            {{ t('common.cancel') }}
          </button><button
            type="submit"
            class="primary"
            :disabled="!actionReason.trim() || disabled"
          >
            {{ t('common.confirm') }}
          </button>
        </footer>
      </form>
    </dialog>
  </section>
</template>

<style scoped>
.problem-grants-panel {
  display: grid;
  gap: 12px;
  min-width: 0;
}
.access-overview {
  display: flex;
  align-items: center;
  flex-wrap: wrap;
  gap: 14px 24px;
  padding: 14px;
  border: 1px solid var(--border);
  border-radius: 5px;
  background: var(--surface);
}
.owner-summary {
  display: flex;
  align-items: center;
  gap: 10px;
  min-width: 0;
  max-width: 100%;
}
.owner-summary > div {
  min-width: 0;
}
.owner-summary strong {
  max-width: 180px;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}
.owner-summary > div,
.scope-summary {
  display: grid;
  gap: 4px;
}
.owner-avatar {
  display: grid;
  place-items: center;
  flex: none;
  width: 36px;
  height: 36px;
  border-radius: 50%;
  color: var(--primary);
  background: var(--primary-soft);
  font-weight: 600;
}
.summary-label {
  display: flex;
  align-items: center;
  gap: 8px;
  color: var(--muted);
  font-size: 12px;
}
.immutable-label {
  padding: 1px 4px;
  border-radius: 3px;
  background: var(--surface-muted);
  font-size: 11px;
}
.access-overview strong {
  font-size: 14px;
  font-weight: 600;
}
.sitewide-button {
  display: inline-flex;
  align-items: center;
  justify-content: center;
  flex: none;
  gap: 10px;
  min-width: 160px;
  min-height: 48px;
  padding: 12px 24px;
  border: 1px solid var(--primary);
  border-radius: 8px;
  background: var(--primary-soft);
  color: var(--primary);
  font-size: 15px;
  font-weight: 600;
  cursor: pointer;
}
.sitewide-button[aria-pressed='true'] {
  background: var(--primary);
  color: #fff;
}
.sitewide-button:not(:disabled):hover {
  filter: brightness(1.12);
}
.sitewide-button:disabled {
  opacity: 0.5;
  cursor: not-allowed;
}
input[type='checkbox'] {
  accent-color: var(--primary);
  margin: 0;
}
.collaboration-summary {
  display: flex;
  flex-wrap: wrap;
  gap: 6px 14px;
  margin-left: auto;
  color: var(--muted);
  font-size: 12px;
}
.access-hint {
  margin: 0;
  color: var(--muted);
  font-size: 12px;
  line-height: 1.6;
}
.global-rules {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: 6px;
  color: var(--muted);
  font-size: 12px;
}
.global-rule {
  display: inline-flex;
  align-items: center;
  gap: 6px;
  padding: 2px 6px;
  border: 1px solid var(--border);
  border-radius: 3px;
}
.global-rule button {
  border: 0;
  background: none;
  cursor: pointer;
  color: inherit;
}
.expired-rule {
  opacity: 0.65;
}
.grants-toolbar {
  display: flex;
  align-items: center;
  flex-wrap: wrap;
  gap: 8px;
}
.add-rule-toggle {
  gap: 8px;
}
.caret {
  transition: transform 0.15s;
}
.caret.expanded {
  transform: rotate(180deg);
}
.history-button {
  margin-left: auto;
}
.selected-count {
  font-size: 12px;
  color: var(--muted);
}
.revoke-selected {
  border: 0;
  background: none;
  padding: 4px;
  color: light-dark(#be123c, #fda4af);
  cursor: pointer;
  font-size: 12px;
}
.grants-form {
  padding: 14px;
  border: 1px solid var(--border);
  border-radius: 5px;
  background: var(--surface-raised);
}
fieldset {
  display: grid;
  gap: 12px;
  margin: 0;
  padding: 0;
  border: 0;
  min-width: 0;
}
.grants-form label,
.access-action-dialog label {
  display: grid;
  align-items: center;
  gap: 5px;
  color: var(--muted);
  font-size: 12px;
}
.grants-form input:not([type='checkbox']),
.grants-form select,
.access-action-dialog input {
  width: 100%;
  min-width: 0;
  height: 32px;
  padding: 5px 8px;
  border-radius: 4px;
  color: var(--text);
  font-size: 13px;
}
.rule-target-row {
  display: grid;
  grid-template-columns: 130px minmax(0, 1fr);
  gap: 12px;
  align-items: start;
}
.target-picker {
  min-width: 0;
  padding-top: 22px;
}
.target-summary {
  color: var(--muted);
  font-size: 12px;
}
.rule-options {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: 12px 24px;
}
.permission-options {
  display: flex;
  align-items: center;
  flex-wrap: wrap;
  gap: 12px;
  font-size: 13px;
}
.permission-options > span {
  color: var(--muted);
  font-size: 12px;
}
.permission-options label {
  display: inline-flex;
  gap: 5px;
  color: var(--text);
  font-size: 13px;
}
.rule-options > label {
  display: flex;
  flex-direction: row;
  gap: 8px;
  white-space: nowrap;
}
.rule-options > label select {
  width: 90px;
}
.rule-options > label input {
  width: 190px;
}
.domain-role-field {
  max-width: 520px;
}
.reason-field {
  grid-template-columns: auto minmax(0, 1fr);
  gap: 10px !important;
}
.form-actions {
  display: flex;
  align-items: center;
  gap: 8px;
  flex-wrap: wrap;
  justify-content: flex-end;
}
.form-actions > button {
  flex: none;
  white-space: nowrap;
}
.form-actions > span {
  margin-right: auto;
  font-size: 12px;
}
.grant-tables {
  display: grid;
  gap: 14px;
  min-width: 0;
}
.error-text {
  margin: 0;
  color: light-dark(#be123c, #fda4af);
  font-size: 13px;
}
.denial-note {
  color: light-dark(#a16207, #facc15);
}
.access-action-dialog {
  width: min(440px, calc(100vw - 32px));
  max-width: none;
  padding: 20px;
  border: 1px solid var(--border);
  border-radius: 8px;
  background: var(--surface);
  color: var(--text);
  box-shadow: 0 18px 44px #00000040;
}
.access-action-dialog::backdrop {
  background: #0009;
}
.access-action-dialog form {
  display: grid;
  gap: 14px;
}
.access-action-dialog h3,
.access-action-dialog p {
  margin: 0;
}
.access-action-dialog h3 {
  font-size: 16px;
}
.access-action-dialog p {
  font-size: 13px;
  line-height: 1.6;
}
.access-action-dialog footer {
  display: flex;
  justify-content: flex-end;
  gap: 8px;
}
@media (max-width: 600px) {
  .form-actions > span {
    flex-basis: 100%;
  }
  .access-overview {
    gap: 12px 18px;
  }
  .collaboration-summary {
    width: 100%;
    margin-left: 0;
  }
  .rule-target-row {
    grid-template-columns: 1fr;
    gap: 8px;
  }
  .target-picker {
    padding-top: 0;
  }
  .rule-options {
    align-items: start;
    gap: 10px;
  }
  .rule-options > label {
    flex-wrap: wrap;
  }
  .reason-field {
    grid-template-columns: 1fr;
  }
}
</style>
