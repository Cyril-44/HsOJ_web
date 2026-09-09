<script setup lang="ts">
import { onMounted, ref } from 'vue'
import { teamApi } from '../features/team/api'
import type { Team } from '../features/team/types'
import { getApiErrorMessage } from '../shared/api/http'

const teams = ref<Team[]>([])
const selectedTeam = ref<Team | null>(null)
const members = ref<string[]>([])
const newTeamName = ref('')
const memberUserId = ref('')
const memberReason = ref('')
const isLoading = ref(true)
const isacting = ref(false)
const errorMessage = ref('')
const actionMessage = ref('')

async function loadTeams(select?: Team | null) {
  isLoading.value = true
  errorMessage.value = ''
  try {
    teams.value = (await teamApi.list()).items
    selectedTeam.value = select ?? teams.value[0] ?? null
    if (selectedTeam.value) await loadMembers(selectedTeam.value)
    else members.value = []
  } catch (error: unknown) {
    errorMessage.value = getApiErrorMessage(error)
  } finally {
    isLoading.value = false
  }
}

async function loadMembers(team: Team) {
  selectedTeam.value = team
  members.value = (await teamApi.members(team.id)).items
}

async function createTeam() {
  if (!newTeamName.value.trim()) {
    actionMessage.value = '团队名称不能为空'
    return
  }
  isacting.value = true
  actionMessage.value = ''
  try {
    const team = await teamApi.create(newTeamName.value.trim())
    newTeamName.value = ''
    await loadTeams(team)
    actionMessage.value = '团队已创建，你已成为所有者'
  } catch (error: unknown) {
    actionMessage.value = getApiErrorMessage(error)
  } finally {
    isacting.value = false
  }
}

async function addMember() {
  if (
    !selectedTeam.value ||
    !memberUserId.value.trim() ||
    !memberReason.value.trim()
  ) {
    actionMessage.value = '请完整填写用户 ID 和添加原因'
    return
  }
  isacting.value = true
  actionMessage.value = ''
  try {
    members.value = (
      await teamApi.addMember(selectedTeam.value.id, {
        userId: memberUserId.value.trim(),
        reason: memberReason.value.trim(),
      })
    ).items
    memberUserId.value = ''
    memberReason.value = ''
    actionMessage.value = '成员已添加'
  } catch (error: unknown) {
    actionMessage.value = getApiErrorMessage(error)
  } finally {
    isacting.value = false
  }
}

onMounted(() => void loadTeams())
</script>

<template>
  <section class="page">
    <div class="page-heading">
      <div>
        <p class="eyebrow">
          Teams
        </p>
        <h1>{{ $t('team.title') }}</h1>
      </div>
    </div>
    <p
      v-if="errorMessage"
      class="error-message card"
    >
      {{ errorMessage }}
    </p>
    <p
      v-if="actionMessage"
      class="success-message card"
    >
      {{ actionMessage }}
    </p>

    <div class="two-column">
      <div class="card">
        <h2>团队列表</h2>
        <div
          v-if="isLoading"
          class="muted"
        >
          {{ $t('common.loading') }}
        </div>
        <div
          v-else-if="teams.length === 0"
          class="muted"
        >
          {{ $t('common.empty') }}
        </div>
        <button
          v-for="team in teams"
          :key="team.id"
          :class="['select-row', { active: selectedTeam?.id === team.id }]"
          type="button"
          @click="loadMembers(team)"
        >
          <strong>{{ team.name }}</strong>
          <span class="mono">{{ team.id }}</span>
        </button>
      </div>

      <div class="card">
        <h2>创建团队</h2>
        <form
          class="stack-form"
          @submit.prevent="createTeam"
        >
          <label>
            团队名称
            <input
              v-model="newTeamName"
              maxlength="128"
              required
            >
          </label>
          <button
            class="primary"
            type="submit"
            :disabled="isacting"
          >
            {{ $t('common.create') }}
          </button>
        </form>
      </div>
    </div>

    <div
      v-if="selectedTeam"
      class="card"
    >
      <div class="section-heading">
        <h2>{{ selectedTeam.name }} · 成员</h2>
        <button
          class="secondary"
          type="button"
          @click="loadMembers(selectedTeam)"
        >
          刷新
        </button>
      </div>
      <ul class="id-list">
        <li
          v-for="member in members"
          :key="member"
          class="mono"
        >
          {{ member }}
        </li>
      </ul>
      <form
        class="form-grid member-form"
        @submit.prevent="addMember"
      >
        <label>
          用户 UUID
          <input
            v-model="memberUserId"
            required
            pattern="[0-9a-fA-F-]{36}"
          >
        </label>
        <label>
          添加原因
          <input
            v-model="memberReason"
            maxlength="2048"
            required
          >
        </label>
        <button
          class="primary"
          type="submit"
          :disabled="isacting"
        >
          添加成员
        </button>
      </form>
    </div>
  </section>
</template>
