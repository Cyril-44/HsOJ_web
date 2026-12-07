<script setup lang="ts">
import { computed, nextTick, ref, watch } from 'vue'
import {
  NConfigProvider,
  NDatePicker,
  zhCN,
  dateZhCN,
  enUS,
  dateEnUS,
} from 'naive-ui'
import IconButton from '../shared/components/IconButton.vue'
import ConfirmDialog from '../shared/components/ConfirmDialog.vue'
import ReasonAction from '../shared/components/ReasonAction.vue'
import ContestFormatGuide from '../features/contest/components/ContestFormatGuide.vue'
import ContestProblemSearch from '../features/contest/components/ContestProblemSearch.vue'
import { useRoute, useRouter } from 'vue-router'
import { useI18n } from 'vue-i18n'
import { contestApi } from '../features/contest/api'
import {
  contestDefaults,
  contestFormats,
  localDateTime,
} from '../features/contest/rules'
import type {
  ContestConfigRevision,
  ContestCreateRequest,
  ContestFormat,
  ContestProblem,
} from '../features/contest/types'
import { getApiErrorMessage } from '../shared/api/http'
import { useWorkspace } from '../shared/domain/useWorkspace'
import { useNotificationMessage } from '../shared/notifications/notifications'
import ResourceGrantsPanel from '../features/problem/components/ProblemGrantsPanel.vue'
import ContestInvitations from '../features/contest/components/ContestInvitations.vue'
import ContestConfigHistory from '../features/contest/components/ContestConfigHistory.vue'

const route = useRoute(),
  router = useRouter()
const { t, locale } = useI18n()
const { teamId, isTeamWorkspace, workspacePath, can } = useWorkspace()
type EditorTab = 'format' | 'problems' | 'access' | 'invitations' | 'history'
const editorTab = ref<EditorTab>(
  Boolean(route.params.contestId) &&
    (route.query.tab === 'access' ||
      route.query.tab === 'invitations' ||
      route.query.tab === 'history')
    ? (route.query.tab as EditorTab)
    : Boolean(route.params.contestId) && route.query.tab === 'problems'
      ? 'problems'
      : 'format',
)
const createdBy = ref('')
const contestData = ref<import('../features/contest/types').ContestRules>()
const canAssignPermissions = ref(false)
const id = computed(() => String(route.params.contestId ?? ''))
const editing = computed(() => Boolean(id.value))
const loading = ref(editing.value),
  saving = ref(false),
  editable = ref(!editing.value)
const error = useNotificationMessage('error')
const defaultProblemLabel = (index: number) =>
  index < 26 ? String.fromCharCode(97 + index) : `p${index + 1}`
const form = ref({
  name: '',
  description: '',
  format: 'fully_open' as ContestFormat,
  startsAt: '',
  endsAt: '',
  ...contestDefaults('fully_open'),
  penaltyMode: 'score' as 'score' | 'submission_lock',
  maxSubmissionsPerProblem: 0,
  problems: [
    {
      label: defaultProblemLabel(0),
      problemSlug: '',
      points: 100,
      maxSubmissions: 0,
    },
  ] as ContestProblem[],
  reason: '',
})
const helpFormat = ref<ContestFormat | null>(null)
const problemRemoval = ref<InstanceType<typeof ConfirmDialog>>()
const pendingProblemIndex = ref<number | null>(null)
function selectTab(tab: EditorTab) {
  editorTab.value = tab
}
function moveTab(event: KeyboardEvent) {
  if (!['ArrowLeft', 'ArrowRight', 'Home', 'End'].includes(event.key)) return
  const tabs = editing.value
    ? canAssignPermissions.value
      ? ['format', 'problems', 'access', 'invitations', 'history']
      : ['format', 'problems', 'history']
    : ['format', 'problems']
  const current = tabs.indexOf(editorTab.value)
  const index =
    event.key === 'Home'
      ? 0
      : event.key === 'End'
        ? tabs.length - 1
        : (current + (event.key === 'ArrowRight' ? 1 : -1) + tabs.length) %
          tabs.length
  event.preventDefault()
  selectTab(tabs[index] as EditorTab)
  void nextTick(() =>
    document
      .querySelector<HTMLButtonElement>(`[data-contest-tab="${tabs[index]}"]`)
      ?.focus(),
  )
}
const timezone = Intl.DateTimeFormat().resolvedOptions().timeZone
const dateRange = computed<[number, number] | null>({
  get: (): [number, number] | null =>
    form.value.startsAt && form.value.endsAt
      ? [Date.parse(form.value.startsAt), Date.parse(form.value.endsAt)]
      : null,
  set: (range: [number, number] | null) => {
    form.value.startsAt = range
      ? localDateTime(new Date(range[0]).toISOString())
      : ''
    form.value.endsAt = range
      ? localDateTime(new Date(range[1]).toISOString())
      : ''
  },
})
const durationHours = computed(() =>
  dateRange.value
    ? Math.round((dateRange.value[1] - dateRange.value[0]) / 360_000) / 10
    : 0,
)
function moveFormat(event: KeyboardEvent) {
  if (
    !(event.target instanceof HTMLElement) ||
    event.target.getAttribute('role') !== 'radio' ||
    !['ArrowLeft', 'ArrowRight', 'Home', 'End'].includes(event.key)
  )
    return
  event.preventDefault()
  const index = contestFormats.indexOf(form.value.format)
  const next =
    event.key === 'Home'
      ? 0
      : event.key === 'End'
        ? contestFormats.length - 1
        : (index +
            (event.key === 'ArrowRight' ? 1 : -1) +
            contestFormats.length) %
          contestFormats.length
  form.value.format = contestFormats[next]!
  void nextTick(() =>
    document.getElementById(`contest-format-${form.value.format}`)?.focus(),
  )
}
let hydrating = false
watch(
  () => form.value.format,
  (format) => {
    if (!hydrating) Object.assign(form.value, contestDefaults(format))
  },
)
function addProblem() {
  const labels = new Set(
    form.value.problems.map((item) => item.label.trim().toLowerCase()),
  )
  let index = 0
  while (labels.has(defaultProblemLabel(index))) index++
  form.value.problems.push({
    label: defaultProblemLabel(index),
    problemSlug: '',
    points: 100,
    maxSubmissions: 0,
  })
}
function requestRemoveProblem(index: number, event: MouseEvent) {
  if (form.value.problems.length < 2) return
  pendingProblemIndex.value = index
  problemRemoval.value?.show(event)
}
function confirmRemoveProblem() {
  const index = pendingProblemIndex.value
  if (index !== null && form.value.problems.length > 1)
    form.value.problems.splice(index, 1)
  pendingProblemIndex.value = null
}
let contestLoadSequence = 0
watch(
  id,
  async (contestId) => {
    const sequence = ++contestLoadSequence
    loading.value = Boolean(contestId)
    editable.value = !contestId
    canAssignPermissions.value = false
    createdBy.value = ''
    contestData.value = undefined
    if (!contestId) {
      hydrating = true
      Object.assign(form.value, {
        name: '',
        description: '',
        format: 'fully_open' as ContestFormat,
        startsAt: '',
        endsAt: '',
        ...contestDefaults('fully_open'),
        penaltyMode: 'score' as const,
        maxSubmissionsPerProblem: 0,
        problems: [
          {
            label: defaultProblemLabel(0),
            problemSlug: '',
            points: 100,
            maxSubmissions: 0,
          },
        ],
        reason: '',
      })
      hydrating = false
      return
    }
    try {
      const contest = await contestApi.detail(contestId)
      if (sequence !== contestLoadSequence) return
      contestData.value = contest
      editable.value = contest.permissions?.manage === true
      canAssignPermissions.value =
        contest.permissions?.assignPermissions === true
      createdBy.value = contest.createdBy
      if (
        !canAssignPermissions.value &&
        ['access', 'invitations'].includes(editorTab.value)
      )
        editorTab.value = 'format'
      hydrating = true
      Object.assign(form.value, {
        ...contest,
        problems: contest.problems.map((item) => ({ ...item })),
        startsAt: localDateTime(contest.startsAt),
        endsAt: localDateTime(contest.endsAt),
        freezeMinutes: contest.freezeMinutes ?? 0,
        penaltyMinutes: contest.penaltyMinutes ?? 0,
        penaltyMode: contest.penaltyMode || 'score',
        description: contest.description ?? '',
        maxSubmissionsPerProblem: contest.maxSubmissionsPerProblem ?? 0,
        reason: t('contest.editReason'),
      })
      await nextTick()
    } catch (cause) {
      if (sequence === contestLoadSequence)
        error.value = getApiErrorMessage(cause)
    } finally {
      if (sequence === contestLoadSequence) {
        hydrating = false
        loading.value = false
      }
    }
  },
  { immediate: true },
)
async function save() {
  if (saving.value) return
  const formElement = document.getElementById(
    'contest-editor-form',
  ) as HTMLFormElement | null
  const invalid = formElement?.querySelector<HTMLElement>(':invalid')
  if (invalid) {
    selectTab(
      (invalid.closest<HTMLElement>('[data-editor-tab]')?.dataset
        .editorTab as EditorTab) ?? 'format',
    )
    await nextTick()
    invalid.focus()
    formElement?.reportValidity()
    return
  }
  const start = Date.parse(form.value.startsAt),
    end = Date.parse(form.value.endsAt)
  if (!Number.isFinite(start) || !Number.isFinite(end) || end <= start) {
    selectTab('format')
    error.value = t('contest.invalidDates')
    return
  }
  saving.value = true
  try {
    const f = form.value
    const payload: ContestCreateRequest = {
      name: f.name.trim(),
      description: f.description,
      format: f.format,
      startsAt: new Date(f.startsAt).toISOString(),
      endsAt: new Date(f.endsAt).toISOString(),
      freezeMinutes: f.freezeMinutes,
      penaltyMinutes: f.penaltyMinutes,
      penaltyMode: f.penaltyMode,
      maxSubmissionsPerProblem: f.maxSubmissionsPerProblem,
      problems: f.problems.map((item) => ({
        ...item,
        label: item.label.trim(),
        problemSlug: item.problemSlug.trim(),
      })),
    }
    const result = editing.value
      ? await contestApi.update(id.value, {
          ...payload,
          expectedRevision: contestData.value?.configVersion ?? 0,
          reason: f.reason.trim(),
        })
      : await contestApi.create({
          ...payload,
          ...(isTeamWorkspace.value ? { teamId: teamId.value } : {}),
        })
    await router.push(workspacePath(`/contests/${result.id}`))
  } catch (cause) {
    error.value = getApiErrorMessage(cause)
  } finally {
    saving.value = false
  }
}
function saveWithReason(reason: string) {
  form.value.reason = reason
  const editorForm = document.getElementById('contest-editor-form')
  if (editorForm instanceof HTMLFormElement) editorForm.requestSubmit()
}
function onConfigRestored(revision: ContestConfigRevision) {
  if (!contestData.value) return
  contestData.value = {
    ...contestData.value,
    ...revision.config,
    configVersion: revision.revision,
  }
  Object.assign(form.value, revision.config, {
    problems: revision.config.problems.map((item) => ({ ...item })),
    startsAt: localDateTime(revision.config.startsAt),
    endsAt: localDateTime(revision.config.endsAt),
    freezeMinutes: revision.config.freezeMinutes ?? 0,
    penaltyMinutes: revision.config.penaltyMinutes ?? 0,
    penaltyMode: revision.config.penaltyMode || 'score',
    description: revision.config.description ?? '',
    maxSubmissionsPerProblem: revision.config.maxSubmissionsPerProblem ?? 0,
    reason: t('contest.editReason'),
  })
}
</script>

<template>
  <section class="page contest-editor">
    <RouterLink
      class="back-link"
      :to="workspacePath(editing ? `/contests/${id}` : '/contests')"
    >
      ← {{ $t('contest.list') }}
    </RouterLink>
    <div class="page-heading">
      <h1>{{ $t(editing ? 'contest.edit' : 'contest.create') }}</h1>
      <ReasonAction
        v-if="!loading && (editing ? editable : can('contest.create'))"
        :action-label="$t(editing ? 'common.save' : 'common.create')"
        :auto-reason="$t('contest.editReason')"
        button-class="primary"
        :disabled="saving"
        @run="saveWithReason"
      />
    </div>
    <template v-if="loading" />
    <template v-else-if="editing ? editable : can('contest.create')">
      <div class="card contest-form">
        <nav
          class="contest-editor-tabs"
          role="tablist"
          :aria-label="$t('contest.editorTabs.label')"
          @keydown="moveTab"
        >
          <button
            v-for="tab in editing
              ? canAssignPermissions
                ? ['format', 'problems', 'access', 'invitations', 'history']
                : ['format', 'problems', 'history']
              : ['format', 'problems']"
            :id="`contest-editor-tab-${tab}`"
            :key="tab"
            :data-contest-tab="tab"
            type="button"
            role="tab"
            :aria-controls="`contest-editor-panel-${tab}`"
            :aria-selected="editorTab === tab"
            :tabindex="editorTab === tab ? 0 : -1"
            :class="{ active: editorTab === tab }"
            :disabled="saving"
            @click="selectTab(tab as EditorTab)"
          >
            {{ $t(`contest.editorTabs.${tab}`) }}
          </button>
        </nav>
        <form
          id="contest-editor-form"
          class="contest-settings-form"
          v-show="editorTab === 'format' || editorTab === 'problems'"
          novalidate
          @submit.prevent="save"
        >
          <fieldset :disabled="saving">
            <section
              v-show="editorTab === 'format'"
              id="contest-editor-panel-format"
              data-editor-tab="format"
              class="editor-tab-panel"
              role="tabpanel"
              aria-labelledby="contest-editor-tab-format"
              tabindex="0"
            >
              <div class="contest-basics">
                <label
                  >{{ $t('contest.name')
                  }}<input v-model="form.name" maxlength="128" required
                /></label>
              </div>
              <label
                >{{ $t('contest.description')
                }}<textarea
                  v-model="form.description"
                  rows="4"
                  :placeholder="$t('contest.descriptionPlaceholder')"
                />
              </label>
              <section
                class="format-section"
                :aria-label="$t('contest.formatLabel')"
              >
                <h2>{{ $t('contest.formatLabel') }}</h2>
                <div
                  class="format-options"
                  role="radiogroup"
                  :aria-label="$t('contest.formatLabel')"
                  @keydown="moveFormat"
                >
                  <div
                    v-for="format in contestFormats"
                    :key="format"
                    class="format-option"
                    :class="{ active: form.format === format }"
                  >
                    <button
                      :id="`contest-format-${format}`"
                      class="format-choice"
                      :tabindex="form.format === format ? 0 : -1"
                      type="button"
                      role="radio"
                      :aria-checked="form.format === format"
                      @click="form.format = format"
                    >
                      {{ $t(`contest.format.${format}`) }}
                    </button>
                    <button
                      class="format-info"
                      type="button"
                      :aria-label="
                        $t('contest.formatGuideLabel', {
                          format: $t(`contest.format.${format}`),
                        })
                      "
                      :aria-expanded="helpFormat === format"
                      aria-controls="contest-format-guide"
                      @click="
                        helpFormat = helpFormat === format ? null : format
                      "
                    >
                      <svg
                        viewBox="0 0 24 24"
                        fill="none"
                        stroke="currentColor"
                        stroke-width="1.7"
                        aria-hidden="true"
                      >
                        <circle cx="12" cy="12" r="9" />
                        <path d="M12 10.5v6M12 7v.5" />
                      </svg>
                    </button>
                  </div>
                </div>
                <ContestFormatGuide
                  v-if="helpFormat"
                  id="contest-format-guide"
                  :format="helpFormat"
                  @close="helpFormat = null"
                />
              </section>
              <div class="contest-schedule-field">
                <div class="schedule-label">
                  <span>{{ $t('contest.schedule') }}</span
                  ><small>{{ timezone }}</small
                  ><span v-if="durationHours > 0" class="duration-badge">{{
                    $t('contest.durationHours', { hours: durationHours })
                  }}</span>
                </div>
                <NConfigProvider
                  :locale="locale === 'zh-CN' ? zhCN : enUS"
                  :date-locale="locale === 'zh-CN' ? dateZhCN : dateEnUS"
                >
                  <NDatePicker
                    v-model:value="dateRange"
                    type="datetimerange"
                    :panel-props="{
                      style: {
                        maxWidth: 'calc(100vw - 24px)',
                        overflowX: 'auto',
                      },
                    }"
                    format="yyyy-MM-dd HH:mm"
                    :time-picker-props="{ format: 'HH:mm' }"
                    :start-placeholder="$t('contest.startsAt')"
                    :end-placeholder="$t('contest.endsAt')"
                    :actions="['confirm']"
                    :disabled="saving"
                  />
                </NConfigProvider>
              </div>
              <div class="contest-numbers">
                <label
                  >{{ $t('contest.freezeMinutes')
                  }}<input
                    v-model.number="form.freezeMinutes"
                    type="number"
                    min="0"
                    required
                /></label>
                <label
                  >{{ $t('contest.penaltyMinutes')
                  }}<input
                    v-model.number="form.penaltyMinutes"
                    type="number"
                    min="0"
                    required
                /></label>
                <label
                  >{{ $t('contest.penaltyMode')
                  }}<select v-model="form.penaltyMode">
                    <option value="score">
                      {{ $t('contest.fakePenalty') }}
                    </option>
                    <option value="submission_lock">
                      {{ $t('contest.realPenalty') }}
                    </option>
                  </select></label
                >
                <label
                  >{{ $t('contest.maxSubmissions')
                  }}<input
                    v-model.number="form.maxSubmissionsPerProblem"
                    type="number"
                    :min="form.format === 'noi' ? 1 : 0"
                    required
                /></label>
              </div>
              <p class="contest-field-hint">
                {{
                  $t(
                    form.penaltyMode === 'submission_lock'
                      ? 'contest.realPenaltyHint'
                      : 'contest.fakePenaltyHint',
                  )
                }}
                {{ $t('contest.scoreboardAutomatic') }}
              </p>
            </section>
            <section
              v-show="editorTab === 'problems'"
              id="contest-editor-panel-problems"
              data-editor-tab="problems"
              class="editor-tab-panel"
              role="tabpanel"
              aria-labelledby="contest-editor-tab-problems"
              tabindex="0"
            >
              <div class="problem-heading">
                <h2>{{ $t('contest.problems') }}</h2>
                <button type="button" class="secondary" @click="addProblem">
                  {{ $t('contest.addProblem') }}
                </button>
              </div>
              <div class="contest-problem-fields">
                <table class="contest-problem-table">
                  <thead>
                    <tr>
                      <th scope="col">#</th>
                      <th scope="col">
                        {{ $t('contest.problemLabel') }}
                      </th>
                      <th scope="col">
                        {{ $t('contest.problemSlug') }}
                      </th>
                      <th scope="col">
                        {{ $t('contest.points') }}
                      </th>
                      <th scope="col">
                        {{ $t('contest.maxSubmissions') }}
                      </th>
                      <th scope="col">
                        <span class="sr-only">{{ $t('common.actions') }}</span>
                      </th>
                    </tr>
                  </thead>
                  <tbody>
                    <tr
                      v-for="(item, index) in form.problems"
                      :key="index"
                      class="contest-problem-input"
                    >
                      <td class="contest-problem-number">{{ index + 1 }}</td>
                      <td>
                        <input
                          v-model="item.label"
                          :aria-label="$t('contest.problemLabel')"
                          required
                          maxlength="16"
                          autocapitalize="none"
                          spellcheck="false"
                        />
                      </td>
                      <td>
                        <ContestProblemSearch v-model="item.problemSlug" />
                      </td>
                      <td>
                        <input
                          v-model.number="item.points"
                          :aria-label="$t('contest.points')"
                          type="number"
                          min="0"
                          required
                        />
                      </td>
                      <td>
                        <input
                          v-model.number="item.maxSubmissions"
                          :aria-label="$t('contest.maxSubmissions')"
                          type="number"
                          min="0"
                          :placeholder="$t('contest.inheritCap')"
                        />
                      </td>
                      <td>
                        <IconButton
                          :disabled="form.problems.length < 2"
                          :label="
                            $t('contest.removeProblem', { label: item.label })
                          "
                          @click="requestRemoveProblem(index, $event)"
                        />
                      </td>
                    </tr>
                  </tbody>
                </table>
              </div>
            </section>
          </fieldset>
        </form>
        <section
          v-if="
            editing &&
            editable &&
            canAssignPermissions &&
            editorTab === 'access'
          "
          id="contest-editor-panel-access"
          class="editor-tab-panel inline-access-panel"
          role="tabpanel"
          aria-labelledby="contest-editor-tab-access"
          tabindex="0"
        >
          <ResourceGrantsPanel
            resource="contest"
            :slug="id"
            :owner-id="createdBy"
          />
        </section>
        <section
          v-if="
            editing &&
            editable &&
            canAssignPermissions &&
            editorTab === 'invitations'
          "
          id="contest-editor-panel-invitations"
          class="editor-tab-panel inline-access-panel"
          role="tabpanel"
          aria-labelledby="contest-editor-tab-invitations"
          tabindex="0"
        >
          <ContestInvitations :contest-id="id" />
        </section>
        <section
          v-if="editing && editable && editorTab === 'history' && contestData"
          id="contest-editor-panel-history"
          class="editor-tab-panel inline-access-panel"
          role="tabpanel"
          aria-labelledby="contest-editor-tab-history"
          tabindex="0"
        >
          <ContestConfigHistory
            :contest="contestData"
            @restored="onConfigRestored"
          />
        </section>
      </div>
    </template>
    <div v-else class="card status-card">
      {{ $t('contest.editForbidden') }}
    </div>
  </section>
  <Teleport to="body">
    <ConfirmDialog
      ref="problemRemoval"
      :title="$t('common.confirm')"
      :message="
        pendingProblemIndex === null
          ? ''
          : $t('contest.removeProblem', {
              label: form.problems[pendingProblemIndex]?.label ?? '',
            })
      "
      :confirm-label="$t('common.delete')"
      danger
      @confirm="confirmRemoveProblem"
      @cancel="pendingProblemIndex = null"
    />
  </Teleport>
</template>

<style scoped>
.contest-editor {
  width: 100%;
  min-width: 0;
}
.contest-editor h1 {
  margin: 8px 0 16px;
  font-size: 1.5rem;
}
.contest-editor .page-heading {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 12px;
}
.contest-form {
  display: grid;
  gap: 16px;
  width: 100%;
  max-width: none;
  padding: 18px 20px;
}
.contest-settings-form fieldset {
  display: grid;
  gap: 16px;
  min-width: 0;
  border: 0;
  padding: 0;
  margin: 0;
}
.contest-editor-tabs {
  display: flex;
  margin: -18px -20px 0;
  border-bottom: 1px solid var(--border);
  overflow-x: auto;
}
.contest-editor-tabs button {
  flex: none;
  padding: 10px 18px;
  border: 0;
  border-bottom: 3px solid transparent;
  color: var(--muted);
  background: transparent;
  font-size: 14px;
  font-weight: 600;
  white-space: nowrap;
  cursor: pointer;
}
.contest-editor-tabs button:hover,
.contest-editor-tabs button.active {
  color: var(--primary);
  background: color-mix(in srgb, var(--primary) 8%, var(--surface));
}
.contest-editor-tabs button.active {
  border-bottom-color: var(--primary);
}
.contest-editor-tabs button:focus-visible {
  outline: 2px solid var(--primary);
  outline-offset: -4px;
}
.editor-tab-panel {
  min-width: 0;
  padding: 2px 0;
}
.inline-access-panel :deep(.access-overview) {
  padding: 10px 12px;
  border-color: var(--border);
  border-radius: 4px;
  background: var(--surface-muted);
}
.contest-settings-form label {
  display: grid;
  gap: 6px;
  min-width: 0;
  font-size: 13px;
}
.contest-settings-form input,
.contest-settings-form select,
.contest-settings-form textarea {
  width: 100%;
  min-width: 0;
  box-sizing: border-box;
  padding: 7px 9px;
  font-size: 13px;
  border-radius: 5px;
}
.contest-settings-form textarea {
  resize: vertical;
}
.contest-basics {
  display: grid;
  grid-template-columns: minmax(0, 1fr);
  gap: 16px;
}
.format-section h2,
.problem-heading h2 {
  margin: 0;
  font-size: 14px;
  font-weight: 600;
}
.format-options {
  display: grid;
  grid-template-columns: repeat(5, minmax(0, 1fr));
  gap: 8px;
  margin-top: 8px;
}
.format-option {
  display: flex;
  align-items: center;
  min-width: 0;
  border: 1px solid var(--border);
  border-radius: 7px;
  background: var(--surface);
}
.format-option.active {
  border-color: var(--primary);
  background: color-mix(in srgb, var(--primary) 9%, var(--surface));
}
.format-option button {
  border: 0;
  background: transparent;
  color: var(--muted);
  cursor: pointer;
}
.format-choice {
  flex: 1;
  align-self: stretch;
  padding: 12px 10px;
  text-align: left;
  font-size: 13px;
  font-weight: 650;
}
.format-option.active .format-choice {
  color: var(--primary);
}
.format-info {
  display: grid;
  place-items: center;
  width: 32px;
  height: 32px;
  padding: 6px;
  margin-right: 4px;
  border-radius: 5px;
}
.format-info svg {
  width: 18px;
  height: 18px;
}
.format-info:hover,
.format-info[aria-expanded='true'] {
  color: var(--primary);
  background: color-mix(in srgb, var(--primary) 12%, transparent);
}
.schedule-label {
  display: flex;
  align-items: center;
  gap: 10px;
  margin-bottom: 7px;
  font-size: 13px;
}
.schedule-label small {
  color: var(--muted);
}
.duration-badge {
  margin-left: auto;
  padding: 2px 7px;
  border-radius: 4px;
  background: var(--primary-soft);
  color: var(--primary);
  font-size: 12px;
}
.contest-numbers {
  display: grid;
  grid-template-columns:
    minmax(135px, 150px) minmax(185px, 200px) minmax(190px, 230px)
    minmax(110px, 130px);
  gap: 12px;
}
.contest-field-hint {
  margin: 0;
  font-size: 12px;
  line-height: 1.6;
  color: var(--muted);
}
.contest-schedule-field :deep(.n-date-picker) {
  width: min(100%, 520px);
  min-width: 0;
}
.contest-schedule-field :deep(.n-date-picker .n-input__input-el) {
  font-size: 12px;
}
.problem-heading,
.form-actions {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 12px;
}
.problem-heading button {
  padding: 5px 10px;
  font-size: 12px;
}
.contest-problem-fields {
  position: relative;
  min-width: 0;
  max-width: 100%;
  overflow-x: auto;
  border-block: 1px solid var(--border);
}
.contest-problem-table {
  width: 100%;
  min-width: 570px;
  table-layout: fixed;
  border-collapse: collapse;
  font-size: 13px;
}
.contest-problem-table th {
  padding: 8px;
  color: var(--muted);
  text-align: left;
  font-weight: 500;
  background: var(--surface-muted);
}
.contest-problem-table th:nth-child(1) {
  width: 42px;
}
.contest-problem-table th:nth-child(2) {
  width: 76px;
}
.contest-problem-table th:nth-child(4),
.contest-problem-table th:nth-child(5) {
  width: 110px;
}
.contest-problem-table th:last-child {
  width: 48px;
}
.contest-problem-table td {
  padding: 7px 8px;
  border-top: 1px solid var(--border);
  vertical-align: middle;
}
.contest-problem-table td:last-child {
  text-align: center;
}
.contest-problem-number {
  color: var(--muted);
  text-align: center;
}
.contest-problem-table tbody tr:hover {
  background: color-mix(in srgb, var(--primary) 3%, transparent);
}
@media (max-width: 850px) {
  .contest-numbers {
    grid-template-columns: repeat(2, minmax(0, 1fr));
  }
}
@media (max-width: 600px) {
  .contest-form {
    padding: 14px;
  }
  .contest-editor-tabs {
    margin: -14px -14px 0;
  }
  .contest-basics {
    grid-template-columns: 1fr;
  }
  .format-options {
    grid-template-columns: repeat(2, minmax(0, 1fr));
  }
  .format-choice {
    padding: 10px;
  }
  .schedule-label {
    flex-wrap: wrap;
  }
  .schedule-label small {
    font-size: 10px;
  }
  .contest-schedule-field :deep(.n-date-picker) {
    width: 100%;
  }
}
</style>
