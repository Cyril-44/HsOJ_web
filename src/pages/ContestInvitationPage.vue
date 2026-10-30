<script setup lang="ts">
import { computed, onBeforeUnmount, ref, watch } from 'vue'
import { useRoute, useRouter } from 'vue-router'
import { useI18n } from 'vue-i18n'
import { contestApi } from '../features/contest/api'
import type { ContestInvitationPreview } from '../features/contest/types'
import ContestSchedule from '../features/contest/components/ContestSchedule.vue'
import { getApiErrorMessage } from '../shared/api/http'
const route = useRoute(),
  router = useRouter(),
  { t } = useI18n()
const id = computed(() => String(route.params.invitationId ?? ''))
const preview = ref<ContestInvitationPreview>(),
  password = ref(''),
  error = ref(''),
  busy = ref(false),
  loading = ref(true)
let generation = 0
async function load() {
  const run = ++generation
  preview.value = undefined
  loading.value = true
  error.value = ''
  password.value = ''
  try {
    const result = await contestApi.invitation(id.value)
    if (run === generation) preview.value = result
  } catch (e) {
    if (run === generation) error.value = getApiErrorMessage(e)
  } finally {
    if (run === generation) loading.value = false
  }
}
async function accept() {
  if (busy.value || !password.value) return
  const run = generation
  busy.value = true
  error.value = ''
  try {
    const result = await contestApi.acceptInvitation(id.value, password.value)
    if (run === generation) {
      password.value = ''
      await router.push(`/contests/${result.contestId}`)
    }
  } catch (e) {
    if (run === generation) error.value = getApiErrorMessage(e)
  } finally {
    if (run === generation) busy.value = false
  }
}
watch(id, load, { immediate: true })
onBeforeUnmount(() => {
  generation++
  password.value = ''
})
</script>
<template>
  <section class="page invitation-page">
    <div class="card invitation-card">
      <p class="eyebrow">
        {{ t('contest.access.invitations') }}
      </p>
      <p v-if="loading">
        {{ t('common.loading') }}
      </p>
      <template v-if="preview">
        <h1>{{ preview.name }}</h1>
        <p class="muted">
          {{ t(`contest.format.${preview.format}`) }}
        </p>
        <ContestSchedule
          :starts-at="preview.startsAt"
          :ends-at="preview.endsAt"
          :now="Date.now()"
        />
        <form @submit.prevent="accept">
          <label>{{ t('contest.access.password')
          }}<input
            v-model="password"
            type="password"
            autocomplete="off"
            required
            maxlength="72"
            :disabled="busy"
          ></label>
          <p class="muted">
            {{ t('contest.access.acceptHint') }}
          </p>
          <button
            class="primary"
            :disabled="busy || !password"
          >
            {{ t(busy ? 'common.loading' : 'contest.access.accept') }}
          </button>
        </form>
      </template>
      <p
        v-if="error"
        role="alert"
      >
        {{ error }}
      </p>
      <button
        v-if="!preview && !loading"
        class="secondary"
        @click="load"
      >
        {{ t('common.retry') }}
      </button>
    </div>
  </section>
</template>
<style scoped>
.invitation-page {
  display: flex;
  justify-content: center;
  padding-top: 48px;
}
.invitation-card {
  width: min(560px, 100%);
}
h1 {
  margin-block: 8px;
}
form {
  display: grid;
  gap: 12px;
  margin-top: 24px;
}
label {
  display: grid;
  gap: 8px;
  font-size: 13px;
}
p {
  line-height: 1.7;
}
</style>
