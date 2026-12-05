<script setup lang="ts">
import { computed } from 'vue'
import { useI18n } from 'vue-i18n'
import type { ProblemGrant, ProblemGrantPermission } from '../types'
type ResourceGrant = Omit<ProblemGrant, 'problemId' | 'permission'> & {
  permission: ProblemGrantPermission | 'batch_test'
}
import ReasonAction from '../../../shared/components/ReasonAction.vue'

const props = defineProps<{
  title: string
  grants: ResourceGrant[]
  selected: string[]
  labels: Map<string, string>
  disabled: boolean
  now: number
  resource?: 'problem' | 'contest'
}>()
const emit = defineEmits<{
  'update:selected': [ids: string[]]
  revoke: [ids: string[], reason: string]
}>()
const { t, locale } = useI18n()
function formatDateTime(value: string) {
  return new Intl.DateTimeFormat(locale.value, {
    dateStyle: 'short',
    timeStyle: 'short',
  }).format(new Date(value))
}
const all = computed(
  () =>
    props.grants.length > 0 &&
    props.grants.every((item) => props.selected.includes(item.id)),
)
const some = computed(() =>
  props.grants.some((item) => props.selected.includes(item.id)),
)
function select(ids: string[], checked: boolean) {
  emit(
    'update:selected',
    checked
      ? [...new Set([...props.selected, ...ids])]
      : props.selected.filter((id) => !ids.includes(id)),
  )
}
</script>

<template>
  <section class="grant-group">
    <header>
      <h3>{{ title }}</h3>
      <span class="rule-count">{{
        t('problemAccess.ruleCount', { count: grants.length })
      }}</span>
    </header>
    <div class="grant-scroll">
      <table class="grant-table">
        <thead>
          <tr>
            <th class="check-column">
              <input
                type="checkbox"
                :aria-label="t('problemAccess.selectAll', { name: title })"
                :checked="all"
                :indeterminate="some && !all"
                :disabled="disabled || !grants.length"
                @change="
                  select(
                    grants.map((item) => item.id),
                    ($event.target as HTMLInputElement).checked,
                  )
                "
              />
            </th>
            <th>{{ t('grants.subject') }}</th>
            <th>{{ t('grants.permission') }}</th>
            <th>{{ t('grants.effect') }}</th>
            <th>{{ t('grants.expires') }}</th>
            <th class="grant-action-column">
              {{ t('problemAccess.actions') }}
            </th>
          </tr>
        </thead>
        <tbody>
          <tr
            v-for="grant in grants"
            :key="grant.id"
            :class="{
              expired: grant.expiresAt && Date.parse(grant.expiresAt) <= now,
            }"
          >
            <td>
              <input
                type="checkbox"
                :checked="selected.includes(grant.id)"
                :aria-label="
                  grant.subjectId
                    ? labels.get(grant.subjectId) || grant.subjectId
                    : t(
                        resource === 'contest'
                          ? 'contest.batch.sitewideRules'
                          : 'problemScope.public',
                      )
                "
                :disabled="disabled"
                @change="
                  select(
                    [grant.id],
                    ($event.target as HTMLInputElement).checked,
                  )
                "
              />
            </td>
            <td>
              <span
                class="grant-subject"
                :title="
                  grant.subjectId ||
                  t(
                    resource === 'contest'
                      ? 'contest.batch.sitewideRules'
                      : 'problemScope.public',
                  )
                "
                >{{
                  grant.subjectKind === 'sitewide'
                    ? t(
                        resource === 'contest'
                          ? 'contest.batch.sitewideRules'
                          : 'problemScope.public',
                      )
                    : labels.get(grant.subjectId ?? '') ||
                      (grant.subjectId ?? '').slice(0, 8)
                }}</span
              ><small v-if="grant.subjectKind === 'team'">{{
                grant.teamRoles?.length
                  ? grant.teamRoles.map((role) => t(`role.${role}`)).join('、')
                  : t('problemAccess.allMembers')
              }}</small>
            </td>
            <td>
              {{
                t(
                  grant.permission === 'batch_test'
                    ? 'contest.batch.permission'
                    : grant.permission === 'edit'
                      ? 'workspaceUpdates.edit'
                      : 'workspaceUpdates.view',
                )
              }}
            </td>
            <td>
              <span class="effect-badge" :class="grant.effect">{{
                t(
                  grant.effect === 'allow'
                    ? 'permissions.allow'
                    : 'permissions.deny',
                )
              }}</span>
            </td>
            <td class="grant-expiry">
              {{
                grant.expiresAt
                  ? formatDateTime(grant.expiresAt)
                  : t('problemAccess.permanent')
              }}<small
                v-if="grant.expiresAt && Date.parse(grant.expiresAt) <= now"
                >{{ t('problemAccess.expired') }}</small
              >
            </td>
            <td class="grant-action-cell">
              <ReasonAction
                :action-label="t('problemAccess.revoke')"
                :auto-reason="
                  t('problemAccess.revokeFor', {
                    name: grant.subjectId
                      ? labels.get(grant.subjectId) ||
                        grant.subjectId.slice(0, 8)
                      : t('problemScope.public'),
                  })
                "
                button-class="revoke-button revoke-button--danger"
                :disabled="disabled"
                @run="emit('revoke', [grant.id], $event)"
              />
            </td>
          </tr>
          <tr v-if="!grants.length">
            <td colspan="6" class="empty-rules">
              {{ t('problemAccess.emptyRules') }}
            </td>
          </tr>
        </tbody>
      </table>
    </div>
  </section>
</template>

<style scoped>
.grant-group {
  min-width: 0;
  border: 1px solid var(--border);
  border-radius: 5px;
  overflow: hidden;
}
header {
  display: flex;
  align-items: center;
  gap: 8px;
  padding: 10px 12px;
  background: var(--surface);
}
h3 {
  margin: 0;
  font-size: 14px;
  font-weight: 600;
}
.rule-count {
  padding: 0 6px;
  border-radius: 4px;
  background: var(--surface-muted);
  color: var(--muted);
  font-size: 12px;
}
.grant-scroll {
  overflow-x: auto;
}
.grant-table {
  width: 100%;
  min-width: 580px;
  border-collapse: collapse;
  text-align: left;
  font-size: 13px;
}
th,
td {
  padding: 9px 10px;
  border-top: 1px solid var(--border);
}
th {
  color: var(--muted);
  background: var(--surface-muted);
  font-size: 12px;
  font-weight: 500;
}
input {
  margin: 0;
  accent-color: var(--primary);
}
.check-column {
  width: 32px;
}
.grant-action-column {
  width: 96px;
  text-align: right;
}
.grant-action-cell {
  text-align: right;
}
.grant-subject {
  font-weight: 500;
  overflow-wrap: anywhere;
}
small {
  display: block;
  margin-top: 3px;
  color: var(--muted);
  font-size: 11px;
}
.grant-expiry {
  white-space: nowrap;
  font-size: 12px;
}
.effect-badge {
  display: inline-block;
  padding: 2px 6px;
  border-radius: 3px;
  font-size: 12px;
}
.allow {
  color: light-dark(#15803d, #86efac);
  background: light-dark(#dcfce7, #163728);
}
.deny {
  color: light-dark(#be123c, #fda4af);
  background: light-dark(#ffe4e6, #431c2c);
}
.expired {
  color: var(--muted);
}
.empty-rules {
  padding: 20px 12px;
  text-align: center;
  color: var(--muted);
}
:deep(.revoke-button) {
  display: inline-flex;
  align-items: center;
  justify-content: center;
  height: 28px;
  padding: 0 11px;
  border: 1px solid color-mix(in srgb, #e11d48 28%, var(--border));
  border-radius: 6px;
  background: color-mix(in srgb, #e11d48 8%, var(--surface));
  color: light-dark(#be123c, #fda4af);
  font-size: 12px;
  font-weight: 500;
  line-height: 1;
  white-space: nowrap;
  cursor: pointer;
  transition:
    background-color 0.15s ease,
    border-color 0.15s ease,
    color 0.15s ease;
}
:deep(.revoke-button:hover:not(:disabled)) {
  background: color-mix(in srgb, #e11d48 16%, var(--surface));
  border-color: light-dark(#e11d48, #fb7185);
}
:deep(.revoke-button:focus-visible) {
  outline: 2px solid light-dark(#e11d48, #fb7185);
  outline-offset: 2px;
}
:deep(.revoke-button:disabled) {
  opacity: 0.5;
  cursor: default;
}
</style>
