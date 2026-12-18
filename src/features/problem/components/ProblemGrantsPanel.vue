<script setup lang="ts">
import { computed, onBeforeUnmount, onMounted, ref, watch } from 'vue'
import { NSelect } from 'naive-ui'
import { useI18n } from 'vue-i18n'
import { problemApi } from '../api'
import type {
  BatchProblemGrants,
  ProblemGrant,
  ProblemGrantPermission,
} from '../types'
import { contestApi } from '../../contest/api'
import type { ContestACLChange } from '../../contest/types'
type ResourceGrant = Omit<ProblemGrant, 'problemId' | 'permission'> & {
  permission: ProblemGrantPermission | 'batch_test'
}
type ResourceGrantChange = Omit<BatchProblemGrants, 'permissions'> & {
  permissions?: Array<'view' | 'edit' | 'batch_test'>
}
import { teamApi } from '../../team/api'
import { useAuthStore } from '../../auth/stores/auth'
import { getApiErrorMessage } from '../../../shared/api/http'
import { notify } from '../../../shared/notifications/notifications'
import { useUserNames } from '../../../shared/user-names/useUserNames'
import GrantSubjectPicker, {
  type GrantSubjectOption,
} from './GrantSubjectPicker.vue'
import ProblemGrantTable from './ProblemGrantTable.vue'
import ACLHistoryDialog from './ACLHistoryDialog.vue'
import ReasonAction from '../../../shared/components/ReasonAction.vue'
import ConfirmDialog from '../../../shared/components/ConfirmDialog.vue'

const props = defineProps<{
  slug: string
  ownerId: string
  problemId?: string
  resource?: 'problem' | 'contest'
}>()
const emit = defineEmits<{
  updated: []
  aclSynced: [revision: number, ownerId?: string]
}>()
const client = computed(() =>
  props.resource === 'contest'
    ? { grants: contestApi.acl }
    : problemApi,
)
const { t } = useI18n()
const auth = useAuthStore()
const { names, resolve } = useUserNames()
const grants = ref<ResourceGrant[]>([])
const revision = ref(0)
const testdataDownloadsEnabled = ref(false)
const loading = ref(false)
const loaded = ref(false)
const saving = ref(false)
const error = ref('')
const historyOpen = ref(false)
const adding = ref(false)
const transferOpen = ref(false)
const recipient = ref<GrantSubjectOption[]>([])
const transferConfirm = ref<InstanceType<typeof ConfirmDialog>>()
const canTransfer = computed(
  () =>
    props.resource !== 'contest' &&
    !!props.problemId &&
    auth.user?.role === 'admin' &&
    auth.user.isSiteOwner,
)
const targetKind = ref<'user' | 'team' | 'sitewide'>('user')
const people = ref<GrantSubjectOption[]>([])
const teams = ref<GrantSubjectOption[]>([])
const teamNames = ref(new Map<string, string>())
const pickedNames = ref(new Map<string, string>())
const resolvingTeams = new Set<string>()
const permissions = ref<Array<'view' | 'edit' | 'batch_test'>>(['view'])
const effect = ref<'allow' | 'deny'>('allow')
const teamRoles = ref<string[]>([])
const expiresAt = ref('')
const selectedIds = ref<string[]>([])
const now = ref(Date.now())
let timer: ReturnType<typeof setInterval> | undefined
let loadGeneration = 0
let mounted = true
const userRules = computed(() =>
  grants.value.filter((item) => item.subjectKind === 'user'),
)
const teamRules = computed(() =>
  grants.value.filter((item) => item.subjectKind === 'team'),
)
const globalRules = computed(() =>
  grants.value.filter((item) => item.subjectKind === 'sitewide'),
)
const globalAccessRules = computed(() =>
  globalRules.value.filter(
    (item) => item.permission === 'view' || item.permission === 'edit',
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
    globalAccessRules.value.some(
      (item) => active(item) && item.effect === 'allow',
    ),
)
const personalCount = computed(
  () =>
    new Set(
      userRules.value
        .filter((item) => active(item) && item.effect === 'allow')
        .map((item) => item.subjectId)
        .filter((id): id is string => Boolean(id)),
    ).size,
)
const teamCount = computed(
  () =>
    new Set(
      teamRules.value
        .filter((item) => active(item) && item.effect === 'allow')
        .map((item) => item.subjectId)
        .filter((id): id is string => Boolean(id)),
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
  get: () =>
    targetKind.value === 'user'
      ? people.value
      : targetKind.value === 'team'
        ? teams.value
        : [],
  set: (items: GrantSubjectOption[]) => {
    if (targetKind.value === 'user') people.value = items
    else if (targetKind.value === 'team') teams.value = items
  },
})
const subjects = computed(() => [
  ...(targetKind.value === 'sitewide'
    ? [{ kind: 'sitewide' as const }]
    : [
        ...people.value.map((item) => ({ kind: 'user' as const, id: item.id })),
        ...teams.value.map((item) => ({ kind: 'team' as const, id: item.id })),
      ]),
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
    validExpiry.value,
)
const disabled = computed(() => saving.value || loading.value || !loaded.value)

function rememberSubjects(items: GrantSubjectOption[]) {
  if (targetKind.value === 'team')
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
    const result = await teamApi.profile(id)
    if (mounted && result.name)
      teamNames.value = new Map([...teamNames.value, [id, result.name]])
  } catch {
    /* Deleted or inaccessible subjects retain their immutable ID. */
  } finally {
    resolvingTeams.delete(id)
  }
}
function apply(result: {
  revision: number
  items: ResourceGrant[]
  testdataDownloadsEnabled?: boolean
  currentOwnerId?: string
  newOwnerId?: string
}) {
  if (props.resource !== 'contest')
    emit('aclSynced', result.revision, result.currentOwnerId ?? result.newOwnerId)
  grants.value = result.items
  revision.value = result.revision
  if (result.testdataDownloadsEnabled !== undefined)
    testdataDownloadsEnabled.value = result.testdataDownloadsEnabled
  now.value = Date.now()
  selectedIds.value = selectedIds.value.filter((id) =>
    grants.value.some((item) => item.id === id),
  )
  for (const item of grants.value) {
    if (
      item.subjectKind === 'user' &&
      item.subjectId &&
      !pickedNames.value.has(item.subjectId)
    )
      resolve(item.subjectId)
    else if (item.subjectKind === 'team' && item.subjectId)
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
function updateGrants(slug: string, payload: ResourceGrantChange) {
  return props.resource === 'contest'
    ? contestApi.batchACL(slug, payload as ContestACLChange)
    : problemApi.batchGrants(slug, payload as BatchProblemGrants)
}
async function save(reason: string) {
  if (!ready.value) return
  saving.value = true
  error.value = ''
  const slug = props.slug
  try {
    const result = await updateGrants(slug, {
      expectedRevision: revision.value,
      subjects: subjects.value,
      permissions: [...permissions.value],
      teamRoles:
        targetKind.value !== 'sitewide' && teams.value.length
          ? [...teamRoles.value]
          : [],
      effect: effect.value,
      expiresAt: expiresAt.value
        ? new Date(expiresAt.value).toISOString()
        : null,
      reason: reason.trim(),
    })
    if (!mounted || slug !== props.slug) return
    apply(result)
    emit('updated')
    people.value = []
    teams.value = []
    adding.value = false
    notify(t('workspaceUpdates.grantsSaved'), 'success')
  } catch (e) {
    if (mounted && slug === props.slug) error.value = getApiErrorMessage(e)
  } finally {
    if (mounted && slug === props.slug) saving.value = false
  }
}

function toggleTransfer() {
  transferOpen.value = !transferOpen.value
  recipient.value = []
}

async function transferOwnership() {
  const { slug, problemId, ownerId } = props
  const target = recipient.value[0]
  if (
    !canTransfer.value ||
    !transferOpen.value ||
    !problemId ||
    !target ||
    target.id === ownerId ||
    canStartAction.value
  )
    return
  saving.value = true
  error.value = ''
  try {
    const result = await problemApi.transferOwnership(slug, {
      expectedProblemId: problemId,
      expectedOwnerId: ownerId,
      expectedRevision: revision.value,
      newOwnerId: target.id,
      reason: t('problemAccess.transferRecord', {
        from: ownerName.value,
        to: target.label,
      }),
    })
    if (!mounted || slug !== props.slug || problemId !== props.problemId) return
    apply(result)
    transferOpen.value = false
    recipient.value = []
    emit('updated')
    notify(t('problemAccess.transferred', { name: target.label }), 'success')
  } catch (e) {
    if (mounted && slug === props.slug) error.value = getApiErrorMessage(e)
  } finally {
    if (mounted && slug === props.slug) saving.value = false
  }
}

async function setTestdataDownloads(enabled: boolean, reason: string) {
  if (props.resource === 'contest' || disabled.value) return
  const slug = props.slug
  saving.value = true
  error.value = ''
  try {
    const result = await problemApi.updateACLSettings(slug, {
      expectedRevision: revision.value,
      testdataDownloadsEnabled: enabled,
      reason: reason.trim(),
    })
    if (!mounted || slug !== props.slug) return
    apply(result)
    emit('updated')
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
const actionReason = ref('')
const actionError = ref('')
function cancelAction() {
  pending.value = null
  actionReason.value = ''
  actionError.value = ''
}
const canStartAction = computed(() => disabled.value || !!pending.value)
const actionTitle = computed(() =>
  pending.value?.kind === 'scope'
    ? t(
        pending.value.enabled
          ? 'problemAccess.enablePublic'
          : 'problemAccess.disablePublic',
      )
    : t('grants.batchDelete', { count: pending.value?.ids.length ?? 0 }),
)
async function runAction(action: PendingAction, reason: string) {
  if (disabled.value) return
  pending.value = action
  actionReason.value = reason.trim()
  actionError.value = ''
  await confirmAction()
}
function requestScope(reason: string) {
  void runAction(
    {
      kind: 'scope',
      enabled: !sitewide.value,
      version: revision.value,
    },
    reason,
  )
}
function requestRevoke(ids: string[], reason: string) {
  if (ids.length > 0 && ids.length <= 200)
    void runAction(
      {
        kind: 'revoke',
        ids: [...ids],
        version: revision.value,
      },
      reason,
    )
}
async function retryAction() {
  if (!pending.value || saving.value) return
  await confirmAction()
}
async function refreshAction() {
  if (!pending.value || saving.value) return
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
      payload.subjects = [{ kind: 'sitewide' }]
      payload.permissions = ['view']
      payload.effect = 'allow'
      payload.expiresAt = null
    } else {
      payload.revokeIds = globalAccessRules.value
        .filter((item) => active(item) && item.effect === 'allow')
        .map((item) => item.id)
      if (!payload.revokeIds.length) {
        saving.value = false
        pending.value = null
        return
      }
    }
    const result = await updateGrants(slug, payload)
    if (!mounted || slug !== props.slug) return
    apply(result)
    emit('updated')
    saving.value = false
    pending.value = null
    actionReason.value = ''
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
    transferOpen.value = false
    recipient.value = []
    pending.value = null
    actionReason.value = ''
    actionError.value = ''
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
})
</script>

<template>
  <section class="problem-grants-panel" :aria-busy="saving || loading">
    <div class="access-overview">
      <div class="owner-summary">
        <span class="owner-avatar" aria-hidden="true">{{
          ownerName.slice(0, 1)
        }}</span>
        <div>
          <span class="summary-label">
            {{ t(resource === 'contest' ? 'contest.access.owner' : 'problemAccess.owner') }}
            <span
              v-if="resource === 'contest'"
              class="immutable-label"
            >{{ t('problemAccess.immutable') }}</span>
          </span>
          <strong :title="ownerId">{{ ownerName }}</strong>
        </div>
        <button
          v-if="canTransfer"
          type="button"
          class="transfer-toggle"
          :aria-expanded="transferOpen"
          :disabled="canStartAction"
          @click="toggleTransfer"
        >
          <svg
            viewBox="0 0 24 24"
            aria-hidden="true"
          >
            <path d="M3 7h17l-4-4M21 17H4l4 4" />
          </svg>
          {{ t('problemAccess.transfer') }}
        </button>
      </div>
      <div class="scope-summary">
        <span class="summary-label">{{ t('problemAccess.scope') }}</span
        ><strong>{{ loaded ? scopeLabel : '—' }}</strong>
      </div>
      <div class="access-actions">
        <ReasonAction
          :action-label="
            t(
              sitewide
                ? 'problemAccess.disableSitewide'
                : 'problemAccess.enableSitewide',
            )
          "
          :auto-reason="
            t(
              sitewide
                ? 'problemAccess.disablePublic'
                : 'problemAccess.enablePublic',
            )
          "
          :button-class="
            sitewide ? 'sitewide-button sitewide-enabled' : 'sitewide-button'
          "
          :aria-pressed="sitewide"
          :disabled="canStartAction || (globalViewDenied && !sitewide)"
          @run="requestScope"
        />
        <ReasonAction
          v-if="resource !== 'contest'"
          :action-label="
            t(
              testdataDownloadsEnabled
                ? 'problemAccess.disableTestdataDownloads'
                : 'problemAccess.enableTestdataDownloads',
            )
          "
          :auto-reason="
            t(
              testdataDownloadsEnabled
                ? 'problemAccess.disableTestdataDownloads'
                : 'problemAccess.enableTestdataDownloads',
            )
          "
          :button-class="
            testdataDownloadsEnabled
              ? 'sitewide-button sitewide-enabled'
              : 'sitewide-button'
          "
          :aria-pressed="testdataDownloadsEnabled"
          :disabled="disabled || !!pending"
          @run="setTestdataDownloads(!testdataDownloadsEnabled, $event)"
        />
      </div>
      <div v-if="loaded" class="collaboration-summary">
        <span>{{
          t('problemAccess.peopleCount', { count: personalCount })
        }}</span
        ><span>{{ t('problemAccess.teamsCount', { count: teamCount }) }}</span
        ><span v-if="denialCount" class="denial-note">{{
          t('problemAccess.denialsCount', { count: denialCount })
        }}</span>
      </div>
    </div>
    <fieldset
      v-if="canTransfer && transferOpen"
      class="owner-transfer"
      :disabled="canStartAction"
      :aria-label="t('problemAccess.transfer')"
    >
      <GrantSubjectPicker
        v-model="recipient"
        kind="user"
        single
        active-only
        :exclude-id="ownerId"
      />
      <div class="transfer-actions">
        <button
          type="button"
          class="secondary"
          @click="toggleTransfer"
        >
          {{ t('common.cancel') }}
        </button>
        <button
          type="button"
          class="primary"
          :disabled="!recipient[0] || recipient[0].id === ownerId"
          @click="transferConfirm?.show($event)"
        >
          {{ t('problemAccess.transfer') }}
        </button>
        <ConfirmDialog
          v-if="recipient[0]"
          :key="recipient[0].id + ownerId + revision"
          ref="transferConfirm"
          :title="t('problemAccess.transfer')"
          :message="t('problemAccess.transferConfirm', {
            slug,
            from: ownerName,
            to: recipient[0].label + ' (' + recipient[0].id.slice(0, 8) + ')',
          })"
          danger
          compact
          @confirm="transferOwnership"
        />
      </div>
    </fieldset>
    <p class="access-hint">
      {{ t('problemAccess.accessHint') }}
    </p>
    <p v-if="globalViewDenied" class="denial-note">
      {{ t('problemAccess.replaceGlobalDeny') }}
    </p>
    <p v-if="error" role="alert" class="error-text">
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
        }}<span class="caret" :class="{ expanded: adding }" aria-hidden="true"
          >⌄</span
        >
      </button>
      <span v-if="selectedIds.length" class="selected-count">{{
        t('grants.selectedCount', { count: selectedIds.length })
      }}</span>
      <ReasonAction
        v-if="selectedIds.length"
        :action-label="t('grants.batchDelete', { count: selectedIds.length })"
        :auto-reason="t('grants.batchDelete', { count: selectedIds.length })"
        button-class="revoke-selected revoke-selected--danger"
        :disabled="canStartAction || selectedIds.length > 200"
        @run="requestRevoke(selectedIds, $event)"
      />
      <button
        v-if="resource === 'contest'"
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
      @submit.prevent
    >
      <fieldset :disabled="saving || !!pending">
        <div class="rule-target-row">
          <label
            >{{ t('problemAccess.ruleType')
            }}<select v-model="targetKind">
              <option value="user">{{ t('workspaceUpdates.people') }}</option>
              <option value="team">{{ t('workspaceUpdates.teams') }}</option>
              <option v-if="resource === 'contest'" value="sitewide">{{
                t('problemScope.public')
              }}</option>
            </select></label
          >
          <div v-if="targetKind !== 'sitewide'" class="target-picker">
            <GrantSubjectPicker
              :key="targetKind"
              v-model="picked"
              :kind="targetKind"
              @resolved="rememberSubjects"
            />
          </div>
        </div>
        <div
          v-if="subjects.length && targetKind !== 'sitewide'"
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
          <div
            class="permission-options"
            role="group"
            :aria-label="t('grants.permission')"
          >
            <span class="rule-option-label">{{ t('grants.permission') }}</span>
            <label
              class="permission-pill"
              :class="{ 'is-selected': permissions.includes('view') }"
            >
              <input
                v-model="permissions"
                class="sr-only"
                type="checkbox"
                value="view"
              />
              <span class="permission-check" aria-hidden="true">{{
                permissions.includes('view') ? '✓' : ''
              }}</span>
              <span>{{ t('workspaceUpdates.view') }}</span>
            </label>
            <label
              class="permission-pill"
              :class="{ 'is-selected': permissions.includes('edit') }"
            >
              <input
                v-model="permissions"
                class="sr-only"
                type="checkbox"
                value="edit"
              />
              <span class="permission-check" aria-hidden="true">{{
                permissions.includes('edit') ? '✓' : ''
              }}</span>
              <span>{{ t('workspaceUpdates.edit') }}</span>
            </label>
            <label
              v-if="resource === 'contest'"
              class="permission-pill"
              :class="{ 'is-selected': permissions.includes('batch_test') }"
            >
              <input
                v-model="permissions"
                class="sr-only"
                type="checkbox"
                value="batch_test"
              />
              <span class="permission-check" aria-hidden="true">{{
                permissions.includes('batch_test') ? '✓' : ''
              }}</span>
              <span>{{ t('contest.batch.permission') }}</span>
            </label>
          </div>
          <div class="effect-options">
            <span class="rule-option-label">{{ t('grants.effect') }}</span>
            <div
              class="effect-toggle"
              role="radiogroup"
              :aria-label="t('grants.effect')"
            >
              <button
                type="button"
                role="radio"
                class="effect-button effect-button--allow"
                :class="{ 'is-active': effect === 'allow' }"
                :aria-checked="effect === 'allow'"
                @click="effect = 'allow'"
              >
                <span aria-hidden="true">✓</span>
                <span>{{ t('permissions.allow') }}</span>
              </button>
              <button
                type="button"
                role="radio"
                class="effect-button effect-button--deny"
                :class="{ 'is-active': effect === 'deny' }"
                :aria-checked="effect === 'deny'"
                @click="effect = 'deny'"
              >
                <span aria-hidden="true">✕</span>
                <span>{{ t('permissions.deny') }}</span>
              </button>
            </div>
          </div>
          <label class="expiry-field"
            >{{ t('grants.expiresAt')
            }}<input v-model="expiresAt" type="datetime-local"
          /></label>
        </div>
        <label
          v-if="teams.length && targetKind !== 'sitewide'"
          class="team-role-field"
          >{{ t('problemScope.domainRoles')
          }}<NSelect
            v-model:value="teamRoles"
            multiple
            :disabled="saving"
            :options="
              ['member', 'admin', 'super_admin', 'owner'].map((value) => ({
                value,
                label: t(`role.${value}`),
              }))
            "
        /></label>
        <p v-if="!validExpiry" class="error-text">
          {{ t('problemAccess.invalidExpiry') }}
        </p>
        <div class="form-actions">
          <span class="muted">{{
            t('workspaceUpdates.targetCount', { count: subjects.length })
          }}</span
          ><button type="button" class="secondary" @click="adding = false">
            {{ t('common.cancel') }}</button
          ><ReasonAction
            :action-label="t('permissions.apply')"
            :auto-reason="t('problemAccess.addRule')"
            button-class="primary"
            :disabled="!ready || !!pending"
            @run="save($event)"
          />
        </div>
      </fieldset>
    </form>
    <div v-if="loaded" class="grant-tables">
      <ProblemGrantTable
        v-model:selected="selectedIds"
        :title="t('problemAccess.peopleRules')"
        :grants="userRules"
        :labels="userNames"
        :disabled="canStartAction"
        :now="now"
        :resource="resource"
        @revoke="requestRevoke"
      />
      <ProblemGrantTable
        v-model:selected="selectedIds"
        :title="t('problemAccess.teamRules')"
        :grants="teamRules"
        :labels="teamNames"
        :disabled="canStartAction"
        :now="now"
        :resource="resource"
        @revoke="requestRevoke"
      />
      <ProblemGrantTable
        v-if="resource === 'contest'"
        v-model:selected="selectedIds"
        :title="t('problemScope.public')"
        :grants="globalRules"
        :labels="userNames"
        :disabled="canStartAction"
        :now="now"
        :resource="resource"
        @revoke="requestRevoke"
      />
    </div>
    <ACLHistoryDialog
      v-if="resource === 'contest'"
      :open="historyOpen"
      :slug="slug"
      resource="contest"
      :history="contestApi.aclHistory"
      :detail="contestApi.aclHistoryDetail"
      @close="historyOpen = false"
    />
    <div
      v-if="pending"
      class="pending-access-action"
      :aria-busy="saving || loading"
    >
      <div>
        <strong>{{ actionTitle }}</strong>
        <p v-if="actionError" role="alert" class="error-text">
          {{ actionError }}
        </p>
        <p v-else class="muted">{{ t('problemAccess.refreshRules') }}</p>
        <p class="pending-reason">
          <span>{{ t('grants.reason') }}:</span> {{ actionReason }}
        </p>
      </div>
      <div class="pending-actions">
        <button
          type="button"
          class="primary"
          :disabled="saving || loading"
          @click="retryAction"
        >
          {{ t('common.retry') }}
        </button>
        <button
          type="button"
          class="secondary"
          :disabled="saving || loading"
          @click="refreshAction"
        >
          {{ t('problemAccess.refreshRules') }}
        </button>
        <button
          type="button"
          class="secondary"
          :disabled="saving"
          @click="cancelAction"
        >
          {{ t('common.cancel') }}
        </button>
      </div>
    </div>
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
.access-actions {
  display: flex;
  align-items: center;
  flex-wrap: wrap;
  gap: 8px;
  max-width: 100%;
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
.transfer-toggle,
.transfer-actions,
.owner-transfer {
  display: flex;
  align-items: center;
  gap: 8px;
}
.transfer-toggle {
  flex: none;
  gap: 5px;
  border: 0;
  border-radius: 5px;
  padding: 6px 8px;
  background: var(--primary-soft);
  color: var(--primary);
  font-size: 13px;
  cursor: pointer;
}
.transfer-toggle:hover,
.transfer-toggle[aria-expanded='true'] {
  background: var(--primary);
  color: white;
}
.transfer-toggle svg {
  width: 16px;
  height: 16px;
  fill: none;
  stroke: currentColor;
  stroke-linecap: round;
  stroke-linejoin: round;
  stroke-width: 1.8;
}
.owner-transfer {
  align-items: flex-start;
  flex-wrap: wrap;
  min-width: 0;
  margin: 0;
  padding: 12px;
  border: 1px solid var(--border);
  border-radius: 5px;
  background: var(--surface);
}
.owner-transfer :deep(.subject-picker) {
  flex: 1 1 280px;
  max-width: 440px;
}
.transfer-actions button {
  min-height: 36px;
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
.problem-grants-panel :deep(.sitewide-button) {
  display: inline-flex;
  align-items: center;
  justify-content: center;
  flex: none;
  gap: 7px;
  min-height: 34px;
  padding: 7px 12px;
  border: 1px solid color-mix(in srgb, var(--primary) 18%, var(--border));
  border-radius: 999px;
  background: color-mix(in srgb, var(--primary) 7%, var(--surface));
  color: var(--primary);
  font-size: 13px;
  font-weight: 500;
  line-height: 1.4;
  cursor: pointer;
  text-decoration: none;
  transition:
    background 0.15s,
    border-color 0.15s;
}
.problem-grants-panel :deep(.sitewide-button:not(:disabled):hover) {
  background: color-mix(in srgb, var(--primary) 14%, var(--surface));
  border-color: var(--primary);
}
.problem-grants-panel :deep(.sitewide-button.sitewide-enabled) {
  background: var(--primary);
  border-color: var(--primary);
  color: white;
}
.problem-grants-panel :deep(.sitewide-button::before) {
  content: '';
  display: inline-block;
  width: 15px;
  height: 15px;
  border: 1.5px solid currentColor;
  border-radius: 50%;
  font-size: 15px;
  line-height: 1;
}
.problem-grants-panel :deep(.sitewide-button.sitewide-enabled::before) {
  content: '✓';
  border-color: transparent;
}
.problem-grants-panel :deep(.sitewide-button:disabled) {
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
:deep(.revoke-selected) {
  display: inline-flex;
  align-items: center;
  justify-content: center;
  height: 32px;
  padding: 0 12px;
  border: 1px solid color-mix(in srgb, #e11d48 30%, var(--border));
  border-radius: 6px;
  background: color-mix(in srgb, #e11d48 9%, var(--surface));
  color: light-dark(#be123c, #fda4af);
  cursor: pointer;
  font-size: 12px;
  font-weight: 500;
  transition:
    background-color 0.15s ease,
    border-color 0.15s ease;
}
:deep(.revoke-selected:hover:not(:disabled)) {
  background: color-mix(in srgb, #e11d48 16%, var(--surface));
  border-color: light-dark(#e11d48, #fb7185);
}
:deep(.revoke-selected:disabled) {
  opacity: 0.5;
  cursor: default;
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
.grants-form label {
  display: grid;
  align-items: center;
  gap: 5px;
  color: var(--muted);
  font-size: 12px;
}
.grants-form input:not([type='checkbox']),
.grants-form select {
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
  gap: 14px 24px;
}
.permission-options,
.effect-options {
  display: flex;
  align-items: center;
  flex-wrap: wrap;
  gap: 10px;
}
.rule-option-label {
  color: var(--muted);
  font-size: 12px;
}
.sr-only {
  position: absolute;
  width: 1px;
  height: 1px;
  padding: 0;
  margin: -1px;
  overflow: hidden;
  clip: rect(0, 0, 0, 0);
  white-space: nowrap;
  border: 0;
}
.permission-pill {
  position: relative;
  display: inline-flex !important;
  flex-direction: row !important;
  align-items: center;
  justify-content: center;
  gap: 8px;
  min-width: 104px;
  min-height: 38px;
  padding: 8px 18px;
  border: 1.5px solid var(--border);
  border-radius: 8px;
  background: var(--surface);
  color: var(--text) !important;
  font-size: 14px !important;
  font-weight: 600;
  line-height: 1;
  cursor: pointer;
  user-select: none;
  transition:
    border-color 0.15s ease,
    background-color 0.15s ease,
    color 0.15s ease,
    box-shadow 0.15s ease;
}
.permission-pill:hover {
  border-color: var(--primary);
}
.permission-pill:has(input:focus-visible) {
  outline: 2px solid var(--primary);
  outline-offset: 2px;
}
.permission-pill.is-selected {
  border-color: var(--primary);
  background: color-mix(in srgb, var(--primary) 13%, var(--surface));
  color: var(--primary) !important;
  box-shadow: inset 0 0 0 1px color-mix(in srgb, var(--primary) 25%, transparent);
}
.permission-check {
  display: inline-grid;
  place-items: center;
  width: 16px;
  height: 16px;
  border: 1.5px solid currentColor;
  border-radius: 4px;
  font-size: 11px;
  font-weight: 700;
  opacity: 0.7;
}
.permission-pill.is-selected .permission-check {
  border-color: var(--primary);
  background: var(--primary);
  color: white;
  opacity: 1;
}
.effect-toggle {
  display: inline-flex;
  padding: 3px;
  gap: 4px;
  border: 1px solid var(--border);
  border-radius: 8px;
  background: var(--surface-muted);
}
.effect-button {
  display: inline-flex;
  align-items: center;
  justify-content: center;
  gap: 5px;
  min-width: 78px;
  height: 30px;
  padding: 0 12px;
  border: 1px solid transparent;
  border-radius: 6px;
  background: transparent;
  color: var(--muted);
  font: inherit;
  font-size: 13px;
  font-weight: 600;
  cursor: pointer;
  transition:
    background-color 0.15s ease,
    border-color 0.15s ease,
    color 0.15s ease;
}
.effect-button:hover:not(.is-active) {
  color: var(--text);
}
.effect-button:focus-visible {
  outline: 2px solid var(--primary);
  outline-offset: 1px;
}
.effect-button--allow.is-active {
  border-color: light-dark(#22c55e, #4ade80);
  background: light-dark(#dcfce7, rgb(34 197 94 / 22%));
  color: light-dark(#15803d, #86efac);
}
.effect-button--deny.is-active {
  border-color: light-dark(#f43f5e, #fb7185);
  background: light-dark(#ffe4e6, rgb(244 63 94 / 22%));
  color: light-dark(#be123c, #fda4af);
}
.expiry-field {
  display: flex !important;
  flex-direction: row;
  align-items: center;
  gap: 8px;
  white-space: nowrap;
}
.expiry-field input {
  width: 196px !important;
}
.team-role-field {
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
.pending-access-action {
  display: flex;
  align-items: flex-start;
  justify-content: space-between;
  flex-wrap: wrap;
  gap: 10px 18px;
  padding: 12px 14px;
  border: 1px solid var(--border);
  border-radius: 6px;
  background: var(--surface-raised);
}
.pending-access-action strong {
  font-size: 13px;
}
.pending-access-action p {
  margin: 5px 0 0;
}
.pending-reason {
  color: var(--muted);
  font-size: 12px;
  overflow-wrap: anywhere;
}
.pending-actions {
  display: flex;
  flex-wrap: wrap;
  gap: 6px;
}
.error-text {
  margin: 0;
  color: light-dark(#be123c, #fda4af);
  font-size: 13px;
}
.denial-note {
  color: light-dark(#a16207, #facc15);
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
  .pending-access-action {
    display: grid;
  }
}
</style>
