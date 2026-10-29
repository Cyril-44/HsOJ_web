<script setup lang="ts">
import { computed, nextTick, onBeforeUnmount, onMounted, ref, watch } from 'vue'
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
  ContestParticipation,
  ContestProblem,
} from '../features/contest/types'
import { getApiErrorMessage } from '../shared/api/http'
import { useDomain } from '../shared/domain/useDomain'
import { useNotificationMessage } from '../shared/notifications/notifications'

const route = useRoute(),
  router = useRouter()
const { t } = useI18n()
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
  participation: 'open' as ContestParticipation,
  startsAt: '',
  endsAt: '',
  ...contestDefaults('fully_open'),
  penaltyMode: 'score' as 'score' | 'submission_lock',
  hideScoreboard: false,
  maxSubmissionsPerProblem: 0,
  problems: [
    { label: 'A', problemSlug: '', points: 100, maxSubmissions: 0 },
  ] as ContestProblem[],
  reason: '',
})
const formatDialog = ref<HTMLDialogElement | null>(null)
const helpFormat = ref<ContestFormat>('fully_open')
function showFormat(format: ContestFormat) {
  helpFormat.value = format
  formatDialog.value?.showModal()
}
onBeforeUnmount(() => formatDialog.value?.close())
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
      hideScoreboard: Boolean(contest.hideScoreboard),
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
  if (
    new Date(form.value.endsAt).getTime() <=
    new Date(form.value.startsAt).getTime()
  ) {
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
      participation: f.participation,
      startsAt: new Date(f.startsAt).toISOString(),
      endsAt: new Date(f.endsAt).toISOString(),
      freezeMinutes: f.freezeMinutes,
      penaltyMinutes: f.penaltyMinutes,
      penaltyMode: f.penaltyMode,
      hideScoreboard: f.hideScoreboard,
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
</script>

<template>
  <section class="page contest-editor">
    <RouterLink
      class="back-link"
      :to="domainPath(editing ? `/contests/${id}` : '/contests')"
      >← {{ $t('contest.list') }}</RouterLink
    >
    <h1>{{ $t(editing ? 'contest.edit' : 'contest.create') }}</h1>
    <div v-if="loading" class="card status-card">
      {{ $t('common.loading') }}
    </div>
    <form
      v-else-if="editing ? editable : can('contest.create')"
      class="card contest-form"
      @submit.prevent="save"
    >
      <fieldset :disabled="saving">
        <label
          >{{ $t('contest.name')
          }}<input v-model="form.name" maxlength="128" required
        /></label>
        <label
          >{{ $t('contest.description')
          }}<textarea
            v-model="form.description"
            rows="6"
            :placeholder="$t('contest.descriptionPlaceholder')"
          />
        </label>
        <div class="format-options" :aria-label="$t('contest.formatHelp')">
          <button
            v-for="format in contestFormats"
            :key="format"
            :class="{ active: form.format === format }"
            type="button"
            @click="showFormat(format)"
          >
            {{ $t(`contest.format.${format}`) }}
            <span aria-hidden="true">ⓘ</span>
          </button>
        </div>
        <div class="contest-form-grid">
          <label
            ><span class="field-heading"
              >{{ $t('contest.formatLabel')
              }}<button
                type="button"
                class="format-info"
                :aria-label="$t('contest.formatHelp')"
                @click="showFormat(form.format)"
              >
                i
              </button></span
            ><select v-model="form.format">
              <option
                v-for="format in contestFormats"
                :key="format"
                :value="format"
              >
                {{ $t(`contest.format.${format}`) }}
              </option>
            </select></label
          >
          <label
            >{{ $t('contest.participationLabel')
            }}<select v-model="form.participation">
              <option
                v-for="mode in ['open', 'domain_members', 'invite']"
                :key="mode"
                :value="mode"
              >
                {{ $t(`contest.participation.${mode}`) }}
              </option>
            </select></label
          >
          <label
            >{{ $t('contest.startsAt')
            }}<input v-model="form.startsAt" type="datetime-local" required
          /></label>
          <label
            >{{ $t('contest.endsAt')
            }}<input v-model="form.endsAt" type="datetime-local" required
          /></label>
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
              <option value="score">{{ $t('contest.fakePenalty') }}</option>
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
        <p class="muted">
          {{
            $t(
              form.penaltyMode === 'submission_lock'
                ? 'contest.realPenaltyHint'
                : 'contest.fakePenaltyHint',
            )
          }}
        </p>
        <label class="checkbox-label"
          ><input v-model="form.hideScoreboard" type="checkbox" />{{
            $t('contest.hideScoreboard')
          }}</label
        >
        <div class="problem-heading">
          <h2>{{ $t('contest.problems') }}</h2>
          <button type="button" class="secondary" @click="addProblem">
            {{ $t('contest.addProblem') }}
          </button>
        </div>
        <div class="contest-problem-fields">
          <div
            v-for="(item, index) in form.problems"
            :key="index"
            class="contest-problem-input"
          >
            <label
              >{{ $t('contest.problemLabel')
              }}<input v-model="item.label" required maxlength="16"
            /></label>
            <label
              >{{ $t('contest.problemSlug')
              }}<ContestProblemSearch v-model="item.problemSlug"
            /></label>
            <label
              >{{ $t('contest.points')
              }}<input
                v-model.number="item.points"
                type="number"
                min="0"
                required
            /></label>
            <label
              >{{ $t('contest.maxSubmissions')
              }}<input
                v-model.number="item.maxSubmissions"
                type="number"
                min="0"
            /></label>
            <button
              type="button"
              class="secondary"
              :disabled="form.problems.length < 2"
              :aria-label="$t('contest.removeProblem', { label: item.label })"
              @click="form.problems.splice(index, 1)"
            >
              ×
            </button>
          </div>
        </div>
        <label v-if="editing"
          >{{ $t('problemEditor.reason')
          }}<input v-model="form.reason" required maxlength="2048"
        /></label>
        <div class="form-actions">
          <button class="primary" type="submit" :disabled="saving">
            {{ $t(editing ? 'common.save' : 'common.create') }}
          </button>
        </div>
      </fieldset>
    </form>
    <div v-else class="card status-card">{{ $t('contest.editForbidden') }}</div>
    <dialog
      ref="formatDialog"
      class="format-dialog"
      :aria-label="$t('contest.formatHelp')"
      @click="
        (event) => {
          if (event.target === formatDialog) formatDialog?.close()
        }
      "
    >
      <p class="eyebrow">{{ $t('contest.formatLabel') }}</p>
      <h2>{{ $t(`contest.format.${helpFormat}`) }}</h2>
      <p>{{ $t(`contest.formatDescription.${helpFormat}`) }}</p>
      <p class="muted">{{ $t('contest.privateSubmissionHint') }}</p>
      <button
        class="primary"
        type="button"
        autofocus
        @click="formatDialog?.close()"
      >
        {{ $t('common.confirm') }}
      </button>
    </dialog>
  </section>
</template>

<style scoped>
.contest-editor {
  max-width: 1120px;
  margin-inline: auto;
}
.field-heading {
  display: flex;
  align-items: center;
  gap: 8px;
}
.format-info {
  display: inline-grid;
  place-items: center;
  width: 19px;
  height: 19px;
  padding: 0;
  border: 1px solid var(--primary);
  border-radius: 50%;
  color: var(--primary);
  background: transparent;
  font-size: 12px;
}
.format-options {
  display: flex;
  gap: 7px;
  flex-wrap: wrap;
}
.format-options button {
  border: 1px solid var(--border);
  background: color-mix(in srgb, var(--primary) 5%, var(--surface));
  color: var(--text);
  font-size: 12px;
  padding: 7px 11px;
  border-radius: 7px;
}
.format-options button.active,
.format-options button:hover {
  border-color: var(--primary);
  color: var(--primary);
}
.format-dialog {
  width: min(490px, calc(100vw - 48px));
  box-sizing: border-box;
  padding: 28px;
  border: 1px solid var(--border);
  border-radius: 16px;
  background: var(--surface);
  color: var(--text);
  box-shadow: 0 24px 80px #0008;
}
.format-dialog::backdrop {
  background: #0009;
  backdrop-filter: blur(3px);
}
.format-dialog h2 {
  margin: 8px 0 18px;
}
.format-dialog p {
  line-height: 1.8;
}
.format-dialog > button {
  display: block;
  margin: 24px 0 0 auto;
}

.contest-form {
  padding: 24px;
  border-top: 3px solid var(--primary);
}
.contest-form fieldset {
  display: grid;
  gap: 16px;
  border: 0;
  padding: 0;
  min-width: 0;
}
.contest-form label {
  display: flex;
  flex-direction: column;
  gap: 7px;
  min-width: 0;
}
.contest-form input,
.contest-form select,
.contest-form textarea {
  width: 100%;
  box-sizing: border-box;
}
.contest-form .checkbox-label {
  flex-direction: row;
  align-items: center;
}
.contest-form .checkbox-label input {
  width: auto;
}
.contest-form-grid {
  display: grid;
  grid-template-columns: repeat(2, minmax(0, 1fr));
  gap: 18px;
}
.problem-heading,
.form-actions {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 12px;
}
.problem-heading h2 {
  margin: 0;
  font-size: 1.1rem;
}
.contest-problem-fields {
  display: grid;
  gap: 12px;
}
.contest-problem-input {
  display: grid;
  grid-template-columns: 70px minmax(100px, 1fr) 90px 110px 36px;
  gap: 10px;
  align-items: end;
}
.contest-problem-input button {
  height: 40px;
  padding: 4px;
}
.form-actions {
  justify-content: flex-end;
}
@media (max-width: 680px) {
  .contest-form {
    padding: 16px;
  }
  .contest-form-grid {
    grid-template-columns: 1fr;
  }
  .contest-problem-input {
    grid-template-columns: 60px minmax(0, 1fr) 36px;
  }
  .contest-problem-input label:nth-child(3),
  .contest-problem-input label:nth-child(4) {
    grid-row: 2;
  }
  .contest-problem-input button {
    grid-column: 3;
    grid-row: 1;
  }
}
</style>
