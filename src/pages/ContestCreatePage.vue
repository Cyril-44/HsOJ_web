<script setup lang="ts">
import { computed, nextTick, onMounted, ref, watch } from 'vue'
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
  ContestCreateRequest,
  ContestFormat,
  ContestProblem,
} from '../features/contest/types'
import { getApiErrorMessage } from '../shared/api/http'
import { useDomain } from '../shared/domain/useDomain'
import { useNotificationMessage } from '../shared/notifications/notifications'

const route = useRoute(),
  router = useRouter()
const { t, locale } = useI18n()
const { apiDomainId, domainPath, can } = useDomain()
const id = computed(() => String(route.params.contestId ?? ''))
const editing = computed(() => Boolean(id.value))
const loading = ref(editing.value),
  saving = ref(false),
  editable = ref(!editing.value)
const error = useNotificationMessage('error')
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
    { label: 'A', problemSlug: '', points: 100, maxSubmissions: 0 },
  ] as ContestProblem[],
  reason: '',
})
const helpFormat = ref<ContestFormat | null>(null)
const problemRemoval = ref<InstanceType<typeof ConfirmDialog>>()
const pendingProblemIndex = ref<number | null>(null)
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
    form.value.problems.map((item) => item.label.toUpperCase()),
  )
  let index = 0
  while (
    labels.has(index < 26 ? String.fromCharCode(65 + index) : `P${index + 1}`)
  )
    index++
  form.value.problems.push({
    label: index < 26 ? String.fromCharCode(65 + index) : `P${index + 1}`,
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
onMounted(async () => {
  if (!editing.value) return
  try {
    const contest = await contestApi.detail(id.value)
    editable.value = contest.permissions?.manage === true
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
    error.value = getApiErrorMessage(cause)
  } finally {
    hydrating = false
    loading.value = false
  }
})
async function save() {
  if (saving.value) return
  const start = Date.parse(form.value.startsAt),
    end = Date.parse(form.value.endsAt)
  if (!Number.isFinite(start) || !Number.isFinite(end) || end <= start) {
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
          reason: f.reason.trim(),
        })
      : await contestApi.create({ ...payload, domainId: apiDomainId.value })
    await router.push(domainPath(`/contests/${result.id}`))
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
</script>

<template>
  <section class="page contest-editor">
    <RouterLink
      class="back-link"
      :to="domainPath(editing ? `/contests/${id}` : '/contests')"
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
    <div
      v-if="loading"
      class="card status-card"
    >
      {{ $t('common.loading') }}
    </div>
    <form
      v-else-if="editing ? editable : can('contest.create')"
      id="contest-editor-form"
      class="card contest-form"
      @submit.prevent="save"
    >
      <fieldset :disabled="saving">
        <div class="contest-basics">
          <label>{{ $t('contest.name')
          }}<input
            v-model="form.name"
            maxlength="128"
            required
          ></label>
        </div>
        <label>{{ $t('contest.description')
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
                @click="helpFormat = helpFormat === format ? null : format"
              >
                <svg
                  viewBox="0 0 24 24"
                  fill="none"
                  stroke="currentColor"
                  stroke-width="1.7"
                  aria-hidden="true"
                >
                  <circle
                    cx="12"
                    cy="12"
                    r="9"
                  />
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
            <span>{{ $t('contest.schedule') }}</span><small>{{ timezone }}</small><span
              v-if="durationHours > 0"
              class="duration-badge"
            >{{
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
                style: { maxWidth: 'calc(100vw - 24px)', overflowX: 'auto' },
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
          <label>{{ $t('contest.freezeMinutes')
          }}<input
            v-model.number="form.freezeMinutes"
            type="number"
            min="0"
            required
          ></label>
          <label>{{ $t('contest.penaltyMinutes')
          }}<input
            v-model.number="form.penaltyMinutes"
            type="number"
            min="0"
            required
          ></label>
          <label>{{ $t('contest.penaltyMode')
          }}<select v-model="form.penaltyMode">
            <option value="score">{{ $t('contest.fakePenalty') }}</option>
            <option value="submission_lock">
              {{ $t('contest.realPenalty') }}
            </option>
          </select></label>
          <label>{{ $t('contest.maxSubmissions')
          }}<input
            v-model.number="form.maxSubmissionsPerProblem"
            type="number"
            :min="form.format === 'noi' ? 1 : 0"
            required
          ></label>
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
        <div class="problem-heading">
          <h2>{{ $t('contest.problems') }}</h2>
          <button
            type="button"
            class="secondary"
            @click="addProblem"
          >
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
                  >
                </td>
                <td><ContestProblemSearch v-model="item.problemSlug" /></td>
                <td>
                  <input
                    v-model.number="item.points"
                    :aria-label="$t('contest.points')"
                    type="number"
                    min="0"
                    required
                  >
                </td>
                <td>
                  <input
                    v-model.number="item.maxSubmissions"
                    :aria-label="$t('contest.maxSubmissions')"
                    type="number"
                    min="0"
                    :placeholder="$t('contest.inheritCap')"
                  >
                </td>
                <td>
                  <IconButton
                    :disabled="form.problems.length < 2"
                    :label="$t('contest.removeProblem', { label: item.label })"
                    @click="requestRemoveProblem(index, $event)"
                  />
                </td>
              </tr>
            </tbody>
          </table>
        </div>
      </fieldset>
    </form>
    <div
      v-else
      class="card status-card"
    >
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
      @cancel="(pendingProblemIndex = null)"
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
  width: 100%;
  max-width: none;
  padding: 18px 20px;
}
.contest-form fieldset {
  display: grid;
  gap: 16px;
  min-width: 0;
  border: 0;
  padding: 0;
  margin: 0;
}
.contest-form label {
  display: grid;
  gap: 6px;
  min-width: 0;
  font-size: 13px;
}
.contest-form input,
.contest-form select,
.contest-form textarea {
  width: 100%;
  min-width: 0;
  box-sizing: border-box;
  padding: 7px 9px;
  font-size: 13px;
  border-radius: 5px;
}
.contest-form textarea {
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
  margin: -8px 0 0;
  font-size: 12px;
  line-height: 1.6;
  color: var(--muted);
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
}
</style>
