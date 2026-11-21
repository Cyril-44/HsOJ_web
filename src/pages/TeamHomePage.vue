<script setup lang="ts">
import { useNotificationMessage } from '../shared/notifications/notifications'
import { computed, onMounted, ref, watch } from 'vue'
import { useI18n } from 'vue-i18n'
import { teamApi } from '../features/team/api'
import type { TeamProfile } from '../features/team/types'
import { useWorkspace } from '../shared/domain/useWorkspace'
import { useTeamStore } from '../shared/domain/stores/team'
import { roleLabelKey } from '../shared/domain/role-catalog'
import { getApiErrorMessage } from '../shared/api/http'
import MarkdownRenderer from '../shared/components/MarkdownRenderer.vue'
import MarkdownEditor from '../shared/components/MarkdownEditor.vue'
import TeamJoin from '../features/social/TeamJoin.vue'
import AvatarSourceField from '../features/file/AvatarSourceField.vue'
import AvatarImage from '../features/file/AvatarImage.vue'
import { isAvatarSourceValid } from '../features/file/avatar-source'
import TeamProfileHistoryDialog from '../features/team/TeamProfileHistoryDialog.vue'

/**
 * 团队主页：档案（图标/名称/签名/加入策略）、我的角色、快捷入口。
 * 档案编辑（owner/super_admin）走 PATCH /teams/{id}（designed 契约）。
 */
const { teamId, profile, teamRole } = useWorkspace()
const { t } = useI18n()
const teamStore = useTeamStore()

const isEditing = ref(false)
const editName = ref('')
const editDescription = ref('')
const editIconUrl = ref('')
const isSaving = ref(false)
const iconUploading = ref(false)
const errorMessage = useNotificationMessage('error')
const actionMessage = useNotificationMessage('success', true)
const memberCount = ref<number | null>(null)
const profileHistory = ref<InstanceType<typeof TeamProfileHistoryDialog>>()

const shown = computed<TeamProfile | undefined>(
  () =>
    (profile.value ?? teamStore.profileOf(teamId.value ?? '')) as
      | TeamProfile
      | undefined,
)

const canEditProfile = computed(
  () => teamRole.value === 'owner' || teamRole.value === 'super_admin',
)
watch(teamId, () => { iconUploading.value = false })

async function loadCount() {
  try {
    const list = await teamApi.members(teamId.value ?? '')
    memberCount.value = list.total
  } catch {
    memberCount.value = null
  }
}

function beginEdit() {
  if (!shown.value) return
  editName.value = shown.value.name
  editDescription.value = shown.value.description ?? ''
  editIconUrl.value = shown.value.iconUrl ?? ''
  isEditing.value = true
}

async function saveProfile() {
  if (iconUploading.value || !isAvatarSourceValid(editIconUrl.value.trim())) {
    if (!iconUploading.value) errorMessage.value = t('profileImage.invalidUrl')
    return
  }
  isSaving.value = true
  errorMessage.value = ''
  actionMessage.value = ''
  try {
    const updated = await teamApi.updateProfile(teamId.value ?? '', {
      name: editName.value.trim() || undefined,
      description: editDescription.value.trim(),
      iconUrl: editIconUrl.value.trim(),
      reason: t('team.reasons.updateProfile'),
    })
    teamStore.putProfile(updated)
    isEditing.value = false
    actionMessage.value = 'team.profileSaved'
  } catch (error: unknown) {
    errorMessage.value = getApiErrorMessage(error)
  } finally {
    isSaving.value = false
  }
}

onMounted(loadCount)
</script>

<template>
  <section class="page team-home">
    <h1 class="sr-only">{{ shown?.name ?? teamId }}</h1>
    <div class="card team-home-card">
      <div class="team-home-head">
        <AvatarImage :source="shown?.iconUrl" :label="shown?.name" class="team-home-icon">
          <span class="team-home-icon team-home-icon--fallback">{{ (shown?.name ?? 'T').slice(0, 1).toUpperCase() }}</span>
        </AvatarImage>
        <div class="team-home-meta">
          <strong class="team-home-title">{{ shown?.name ?? teamId }}</strong>
          <p class="team-home-facts">
            <span class="mono team-home-uuid">{{ teamId }}</span>
            <span
              v-if="memberCount !== null"
              class="muted"
            >· {{ $t('team.memberCount', { n: memberCount }) }}</span>
            <span class="muted">· {{ $t('team.joinType') }}: {{ $t(shown?.joinType==='open' ? 'social.openJoin' : shown?.joinType==='invite' ? 'social.requestJoin' : 'social.closedJoin') }}</span>
            <span class="muted">· {{ $t(roleLabelKey(teamRole)) }}</span>
          </p>
        </div>
        <button
          v-if="canEditProfile && !isEditing"
          class="secondary"
          type="button"
          @click="beginEdit"
        >
          {{ $t('team.editProfile') }}
        </button>
        <button
          v-if="canEditProfile && !isEditing"
          class="secondary"
          type="button"
          @click="profileHistory?.show()"
        >
          {{ $t('contentHistory.title') }}
        </button>
      </div>

      <!-- 主页 Markdown 简介（团队档案 description） -->
      <div class="team-home-intro">
        <MarkdownRenderer
          v-if="shown?.description"
          :source="shown.description"
        />
        <p
          v-else
          class="muted"
        >
          {{ $t('team.noSignature') }}
        </p>
      </div>

      <form
        v-if="isEditing"
        class="team-home-edit"
        @submit.prevent="saveProfile"
      >
        <label>
          {{ $t('team.name') }}
          <input
            v-model="editName"
            maxlength="128"
          >
        </label>
        <div class="editor-field">
          <div class="field-label">
            {{ $t('team.homepageIntro') }}
          </div>
          <MarkdownEditor v-model="editDescription" />
        </div>
        <div class="team-icon-source">
          <span>{{ $t('team.iconUrl') }}</span>
          <AvatarSourceField :key="teamId" v-model="editIconUrl" :input-label="$t('team.iconUrl')" :disabled="isSaving" @uploading="iconUploading = $event" />
        </div>
        <div class="button-row">
          <button
            class="primary"
            type="submit"
            :disabled="isSaving || iconUploading"
          >
            {{ $t('common.save') }}
          </button>
          <button
            class="secondary"
            type="button"
            @click="isEditing = false"
          >
            {{ $t('common.cancel') }}
          </button>
        </div>
      </form>
    </div>
    <TeamProfileHistoryDialog
      ref="profileHistory"
      :team-id="teamId ?? ''"
      :can-restore="canEditProfile"
      @restored="teamStore.putProfile($event)"
    />

    <TeamJoin />
  </section>
</template>

<style scoped>
.team-home {
  display: flex;
  flex-direction: column;
  gap: 12px;
}

.team-home-card {
  display: flex;
  flex-direction: column;
  gap: 12px;
}

.team-home-head {
  display: flex;
  align-items: flex-start;
  gap: 16px;
}

.team-home-icon {
  width: 64px;
  height: 64px;
  border-radius: 16px;
  object-fit: cover;
  flex: none;
}

.team-home-icon--fallback {
  display: inline-flex;
  align-items: center;
  justify-content: center;
  font-size: 26px;
  font-weight: 700;
  background: color-mix(in srgb, #4c6ef5 18%, transparent);
  color: #4c6ef5;
}

.team-home-meta {
  display: flex;
  flex-direction: column;
  gap: 4px;
  flex: 1;
  min-width: 0;
}
.team-home-title {
  font-size: 1rem;
}

.team-home-facts {
  display: flex;
  flex-wrap: wrap;
  gap: 8px;
  font-size: 13px;
}

.team-home-uuid {
  color: #9aa4b2;
  font-size: 12px;
  user-select: all;
}

.team-home-edit {
  display: flex;
  flex-direction: column;
  gap: 10px;
  border-top: 1px solid color-mix(in srgb, currentColor 10%, transparent);
  padding-top: 12px;
}

.team-home-intro {
  border-top: 1px solid color-mix(in srgb, currentColor 8%, transparent);
  padding-top: 10px;
}

.team-home-edit label {
  display: flex;
  flex-direction: column;
  gap: 4px;
  font-size: 14px;
}

.team-icon-source {
  display: flex;
  flex-direction: column;
  gap: 4px;
  font-size: 14px;
}


</style>
