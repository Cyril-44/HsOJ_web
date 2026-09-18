<script setup lang="ts">
import { ref } from 'vue'
import { useRouter } from 'vue-router'
import { useI18n } from 'vue-i18n'
import { useNotificationMessage } from '../shared/notifications/notifications'
import { getApiErrorMessage } from '../shared/api/http'
const router = useRouter()
const { t: t_display } = useI18n()
const isCreating = ref(false)
const createError = useNotificationMessage('error')
import { teamApi } from '../features/team/api'
const newName = ref('')
const newDescription = ref('')
const newIsPublic = ref(true)
const actionMessage = useNotificationMessage('success')
async function createTeam() {
  if (!newName.value.trim()) {
    createError.value = String(t_display('team.nameRequired'))
    return
  }
  isCreating.value = true
  createError.value = ''
  try {
    const team = await teamApi.create(newName.value.trim(), {
      description: newDescription.value.trim() || undefined,
      isPublic: newIsPublic.value,
    })
    actionMessage.value = String(t_display('team.created'))
    newName.value = ''
    newDescription.value = ''
    await router.push(`/team/${team.id}/home`)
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
      :to="'/teams'"
    >
      ← {{ $t('team.title') }}
    </RouterLink>
    <h1>{{ $t('team.add') }}</h1>
    <form
      class="card team-create-form"
      @submit.prevent="createTeam"
    >
      <label>
        {{ $t('team.name') }}
        <input
          v-model="newName"
          maxlength="128"
          required
        >
      </label>
      <label>
        {{ $t('team.signature') }}
        <input
          v-model="newDescription"
          maxlength="2048"
          :placeholder="$t('team.signaturePlaceholder')"
        >
      </label>
      <label class="checkbox-label">
        <input
          v-model="newIsPublic"
          type="checkbox"
        >
        {{ $t('team.isPublic') }}
      </label>

      <button
        class="primary"
        type="submit"
        :disabled="isCreating"
      >
        {{ $t('common.create') }}
      </button>
    </form>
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
