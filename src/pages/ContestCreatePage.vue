<script setup lang="ts">
import { ref } from 'vue'
import { useRouter } from 'vue-router'
import { useI18n } from 'vue-i18n'
import { useNotificationMessage } from '../shared/notifications/notifications'
import { getApiErrorMessage } from '../shared/api/http'
import { useDomain } from '../shared/domain/useDomain'
import PermissionGuard from '../shared/components/PermissionGuard.vue'
const router = useRouter()
const { t } = useI18n()
const { apiDomainId, domainPath } = useDomain()
const isCreating = ref(false)
const createError = useNotificationMessage('error')
import { contestApi } from '../features/contest/api'
import type { ContestFormat } from '../features/contest/types'
const form = ref({
  name: '',
  format: 'fully_open' as ContestFormat,
  startsAt: '',
  endsAt: '',
  freezeMinutes: 60,
  penaltyMinutes: 20,
  problemsText: '',
})

/** 题目清单文本（每行 `A problem-slug`）→ problems 数组。 */
function parseProblems(): Array<{ label: string; problemSlug: string }> {
  return form.value.problemsText
    .split('\n')
    .map((line) => line.trim())
    .filter(Boolean)
    .map((line) => {
      const [label, ...rest] = line.split(/\s+/)
      return { label, problemSlug: rest.join(' ') }
    })
    .filter((item) => item.label && item.problemSlug)
}

async function createContest() {
  const problems = parseProblems()
  if (!form.value.name.trim() || !form.value.startsAt || !form.value.endsAt) {
    createError.value = t('contest.formRequired')
    return
  }
  if (problems.length === 0) {
    createError.value = t('contest.problemsRequired')
    return
  }
  isCreating.value = true
  createError.value = ''
  try {
    const created = await contestApi.create({
      domainId: apiDomainId.value,
      name: form.value.name.trim(),
      format: form.value.format,
      startsAt: new Date(form.value.startsAt).toISOString(),
      endsAt: new Date(form.value.endsAt).toISOString(),
      freezeMinutes: form.value.freezeMinutes,
      penaltyMinutes: form.value.penaltyMinutes,
      problems,
    })
    await router.push(domainPath(`/contests/${created.id}`))
  } catch (error: unknown) {
    createError.value = getApiErrorMessage(error)
  } finally {
    isCreating.value = false
  }
}
</script>
<template>
  <section class="page">
    <RouterLink
      class="back-link"
      :to="domainPath('/contests')"
    >
      ← {{ $t('contest.list') }}
    </RouterLink>
    <h1>{{ $t('contest.create') }}</h1>
    <PermissionGuard permission="contest.create">
      <form
        class="card contest-create-form"
        @submit.prevent="createContest"
      >
        <label>
          {{ $t('contest.name') }}
          <input
            v-model="form.name"
            maxlength="128"
            required
          >
        </label>
        <div class="contest-form-grid">
          <label>
            {{ $t('contest.formatLabel') }}
            <select v-model="form.format">
              <option value="fully_open">
                fully_open · {{ $t('contest.format.fully_open') }}
              </option>
              <option value="acm">acm · {{ $t('contest.format.acm') }}</option>
              <option value="noi">noi · {{ $t('contest.format.noi') }}</option>
              <option value="csp">csp · {{ $t('contest.format.csp') }}</option>
            </select>
          </label>
          <label>
            {{ $t('contest.freezeMinutes') }}
            <input
              v-model.number="form.freezeMinutes"
              type="number"
              min="0"
            >
          </label>
          <label>
            {{ $t('contest.penaltyMinutes') }}
            <input
              v-model.number="form.penaltyMinutes"
              type="number"
              min="0"
            >
          </label>
        </div>
        <div class="contest-form-grid">
          <label>
            {{ $t('contest.startsAt') }}
            <input
              v-model="form.startsAt"
              type="datetime-local"
              required
            >
          </label>
          <label>
            {{ $t('contest.endsAt') }}
            <input
              v-model="form.endsAt"
              type="datetime-local"
              required
            >
          </label>
        </div>
        <label>
          {{ $t('contest.problems') }}
          <textarea
            v-model="form.problemsText"
            rows="4"
            class="mono"
            :placeholder="$t('contest.problemsPlaceholder')"
          />
        </label>

        <button
          class="primary"
          type="submit"
          :disabled="isCreating"
        >
          {{ $t('common.create') }}
        </button>
      </form>
    </PermissionGuard>
  </section>
</template>
<style scoped>
form {
  display: flex;
  flex-direction: column;
  gap: 16px;
}
label {
  display: flex;
  flex-direction: column;
  gap: 6px;
}
.checkbox-label {
  flex-direction: row;
}
</style>
