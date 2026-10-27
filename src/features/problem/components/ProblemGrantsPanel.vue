<script setup lang="ts">
import { computed, onMounted, ref, watch } from 'vue'
import { useDebouncedSearch } from '../../../shared/composables/useDebouncedSearch'
import { NSelect } from 'naive-ui'
import { useI18n } from 'vue-i18n'
import { problemApi } from '../api'
import { teamApi } from '../../team/api'
import type { ProblemGrant } from '../types'
import { getApiErrorMessage } from '../../../shared/api/http'
import { notify } from '../../../shared/notifications/notifications'
import { useUserNames } from '../../../shared/user-names/useUserNames'
import UserPicker, { type PickedUser } from '../../user/UserPicker.vue'
import ACLHistoryDialog from './ACLHistoryDialog.vue'
import ConfirmDialog from '../../../shared/components/ConfirmDialog.vue'

const props = defineProps<{ slug: string }>()
const { t } = useI18n()
const grants = ref<ProblemGrant[]>([])
const loading = ref(false)
const saving = ref(false)
const error = ref('')
const users = ref<PickedUser[]>([])
const teamIds = ref<string[]>([])
const teams = ref<{ label: string; value: string }[]>([])
const permissions = ref<('view' | 'edit')[]>(['view'])
const effect = ref<'allow' | 'deny'>('allow')
const revision = ref(0)
const historyOpen = ref(false)
const sitewide = ref(false)
const domainRoles = ref<string[]>([])
const expiresAt = ref('')
const reason = ref('')
const selectedIds = ref<string[]>([])
const deleteDialog = ref<InstanceType<typeof ConfirmDialog> | null>(null)
const { names, resolve } = useUserNames()
const subjects = computed(() => [
  ...(sitewide.value
    ? [{ kind: 'domain' as const, id: '00000000-0000-0000-0000-000000000000' }]
    : []),
  ...users.value.map((user) => ({ kind: 'user' as const, id: user.id })),
  ...teamIds.value.map((id) => ({ kind: 'domain' as const, id })),
])
const ready = computed(
  () =>
    !saving.value &&
    subjects.value.length > 0 &&
    subjects.value.length <= 100 &&
    permissions.value.length > 0 &&
    !!reason.value.trim(),
)
async function load() {
  loading.value = true
  try {
    const result = await problemApi.grants(props.slug)
    grants.value = result.items
    revision.value = result.revision
    for (const grant of grants.value)
      if (grant.subjectKind === 'user') resolve(grant.subjectId)
    selectedIds.value = []
  } catch (e) {
    error.value = getApiErrorMessage(e)
  } finally {
    loading.value = false
  }
}
const teamQuery = ref('')
let teamGeneration = 0
useDebouncedSearch(teamQuery, 300, () => void loadTeams())
async function loadTeams() {
  const run = ++teamGeneration
  try {
    const result = await teamApi.list({
      q: teamQuery.value.trim() || undefined,
      page: 1,
      pageSize: 30,
    })
    if (run !== teamGeneration) return
    const selected = teams.value.filter((item) =>
      teamIds.value.includes(item.value),
    )
    teams.value = [
      ...new Map(
        [
          ...selected,
          ...result.items.map((team) => ({ label: team.name, value: team.id })),
        ].map((item) => [item.value, item]),
      ).values(),
    ]
  } catch (e) {
    error.value = getApiErrorMessage(e)
  }
}
function subjectLabel(grant: ProblemGrant) {
  if (
    grant.subjectKind === 'domain' &&
    grant.subjectId === '00000000-0000-0000-0000-000000000000'
  )
    return t('problemScope.public')
  return grant.subjectKind === 'user'
    ? names.value.get(grant.subjectId) || grant.subjectId
    : teams.value.find((team) => team.value === grant.subjectId)?.label ||
        grant.subjectId
}
async function save() {
  if (!ready.value) return
  saving.value = true
  error.value = ''
  try {
    await problemApi.batchGrants(props.slug, {
      expectedRevision: revision.value,
      domainRoles: sitewide.value ? [] : domainRoles.value,
      subjects: subjects.value,
      permissions: permissions.value,
      effect: effect.value,
      expiresAt: expiresAt.value
        ? new Date(expiresAt.value).toISOString()
        : null,
      reason: reason.value.trim(),
    })
    notify(t('workspaceUpdates.grantsSaved'), 'success')
    await load()
  } catch (e) {
    error.value = getApiErrorMessage(e)
  } finally {
    saving.value = false
  }
}
async function removeSelected() {
  if (saving.value || !selectedIds.value.length || !reason.value.trim()) return
  saving.value = true
  error.value = ''
  try {
    await problemApi.batchGrants(props.slug, {
      expectedRevision: revision.value,
      revokeIds: selectedIds.value,
      reason: reason.value.trim(),
    })
    await load()
    notify(t('grants.deleted'), 'success')
  } catch (e) {
    error.value = getApiErrorMessage(e)
  } finally {
    saving.value = false
  }
}
watch(() => props.slug, load)
onMounted(() => {
  void load()
  void loadTeams()
})
defineExpose({ reload: load })
</script>

<template>
  <section class="problem-grants-panel" :aria-busy="saving">
    <p class="muted">{{ t('workspaceUpdates.grantHint') }}</p>
    <p v-if="error" role="alert" class="error-text">{{ error }}</p>
    <form class="card grants-form" @submit.prevent="save">
      <h3>{{ t('workspaceUpdates.batchGrant') }}</h3>
      <label class="permission-options"
        ><input v-model="sitewide" type="checkbox" />{{
          t('problemScope.public')
        }}</label
      >
      <div class="grants-targets">
        <label
          >{{ t('workspaceUpdates.people') }}<UserPicker v-model="users"
        /></label>
        <label
          >{{ t('workspaceUpdates.teams') }}
          <NSelect
            v-model:value="teamIds"
            multiple
            filterable
            remote
            @search="teamQuery = $event"
            :options="teams"
            :placeholder="t('workspaceUpdates.selectTeams')"
          />
        </label>
      </div>
      <label v-if="teamIds.length && !sitewide"
        >{{ t('problemScope.domainRoles')
        }}<NSelect
          v-model:value="domainRoles"
          multiple
          :options="
            ['member', 'admin', 'super_admin', 'owner'].map((value) => ({
              value,
              label: $t(`role.${value}`),
            }))
          "
      /></label>
      <fieldset class="permission-options">
        <legend>{{ t('grants.permission') }}</legend>
        <label
          ><input v-model="permissions" type="checkbox" value="view" />{{
            t('workspaceUpdates.view')
          }}</label
        >
        <label
          ><input v-model="permissions" type="checkbox" value="edit" />{{
            t('workspaceUpdates.edit')
          }}</label
        >
      </fieldset>
      <div class="grants-grid">
        <label
          >{{ t('grants.effect') }}
          <select v-model="effect">
            <option value="allow">{{ t('permissions.allow') }}</option>
            <option value="deny">{{ t('permissions.deny') }}</option>
          </select>
        </label>
        <label
          >{{ t('grants.expiresAt')
          }}<input v-model="expiresAt" type="datetime-local"
        /></label>
      </div>
      <label
        >{{ t('grants.reason')
        }}<input v-model="reason" maxlength="2048" required
      /></label>
      <div class="button-row">
        <span class="muted">{{
          t('workspaceUpdates.targetCount', { count: subjects.length })
        }}</span>
        <button class="primary" type="submit" :disabled="!ready">
          {{ t('permissions.apply') }}
        </button>
      </div>
    </form>
    <div class="grants-toolbar">
      <button type="button" @click="historyOpen = true">
        {{ t('problemScope.aclHistory') }}
      </button>
      <span>{{
        t('grants.selectedCount', { count: selectedIds.length })
      }}</span>
      <button
        class="danger"
        :disabled="saving || !selectedIds.length || !reason.trim()"
        @click="deleteDialog?.show()"
      >
        {{ t('grants.batchDelete', { count: selectedIds.length }) }}
      </button>
    </div>
    <p v-if="loading" class="muted">{{ t('common.loading') }}</p>
    <div v-else class="grants-scroll">
      <table class="grants-table">
        <thead>
          <tr>
            <th />
            <th>{{ t('grants.subject') }}</th>
            <th>{{ t('grants.permission') }}</th>
            <th>{{ t('grants.effect') }}</th>
            <th>{{ t('grants.expires') }}</th>
          </tr>
        </thead>
        <tbody>
          <tr v-for="grant in grants" :key="grant.id">
            <td>
              <input
                v-model="selectedIds"
                type="checkbox"
                :value="grant.id"
                :aria-label="subjectLabel(grant)"
              />
            </td>
            <td :title="grant.subjectId">
              {{
                t(
                  grant.subjectKind === 'domain'
                    ? 'workspaceUpdates.teams'
                    : 'workspaceUpdates.people',
                )
              }}
              · {{ subjectLabel(grant) }}
            </td>
            <td>
              <span v-if="grant.domainRoles?.length"
                >{{ grant.domainRoles.join(', ') }} ·
              </span>
              {{
                t(
                  grant.permission === 'edit'
                    ? 'workspaceUpdates.edit'
                    : 'workspaceUpdates.view',
                )
              }}
            </td>
            <td>
              {{
                t(
                  grant.effect === 'allow'
                    ? 'permissions.allow'
                    : 'permissions.deny',
                )
              }}
            </td>
            <td>
              {{
                grant.expiresAt
                  ? new Date(grant.expiresAt).toLocaleString()
                  : '—'
              }}
            </td>
          </tr>
        </tbody>
      </table>
      <p v-if="!grants.length" class="muted">{{ t('grants.empty') }}</p>
    </div>
    <ACLHistoryDialog
      :open="historyOpen"
      :slug="slug"
      :revision="revision"
      @close="historyOpen = false"
      @restored="load"
    />
    <ConfirmDialog
      ref="deleteDialog"
      :title="t('grants.batchDelete', { count: selectedIds.length })"
      :message="t('workspaceUpdates.revokeConfirm')"
      danger
      @confirm="removeSelected"
    />
  </section>
</template>

<style scoped>
.problem-grants-panel,
.grants-form {
  display: flex;
  flex-direction: column;
  gap: 14px;
  min-width: 0;
}
.grants-targets,
.grants-grid {
  display: grid;
  grid-template-columns: repeat(2, minmax(0, 1fr));
  gap: 16px;
}
.grants-form label {
  display: flex;
  flex-direction: column;
  gap: 6px;
}
.permission-options {
  display: flex;
  gap: 24px;
  border: 0;
  padding: 0;
}
.permission-options label {
  flex-direction: row;
  align-items: center;
}
.permission-options legend {
  margin-bottom: 8px;
}
.grants-toolbar {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 12px;
  flex-wrap: wrap;
}
.grants-scroll {
  overflow-x: auto;
}
.grants-table {
  width: 100%;
  border-collapse: collapse;
  text-align: left;
}
.grants-table td,
.grants-table th {
  padding: 10px;
  border-bottom: 1px solid var(--border);
}
.error-text {
  color: var(--danger, #e5484d);
}
@media (max-width: 700px) {
  .grants-targets,
  .grants-grid {
    grid-template-columns: 1fr;
  }
}
</style>
