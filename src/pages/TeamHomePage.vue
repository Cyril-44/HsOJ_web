<script setup lang="ts">
import { useNotificationMessage } from '../shared/notifications/notifications'
import { computed, onMounted, ref } from 'vue'
import { teamApi } from '../features/team/api'
import type { TeamProfile } from '../features/team/types'
import { useDomain } from '../shared/domain/useDomain'
import { useDomainStore } from '../shared/domain/stores/domain'
import { roleLabelKey } from '../shared/domain/role-catalog'
import { getApiErrorMessage } from '../shared/api/http'
import MarkdownRenderer from '../shared/components/MarkdownRenderer.vue'
import MarkdownEditor from '../shared/components/MarkdownEditor.vue'
import TeamJoin from '../features/social/TeamJoin.vue'

/**
 * 团队主页：档案（图标/名称/签名/加入策略）、我的角色、快捷入口。
 * 档案编辑（owner/super_admin）走 PATCH /teams/{id}（designed 契约）。
 */
const { domainId, profile, role, domainPath } = useDomain()
const domainStore = useDomainStore()

const isEditing = ref(false)
const editName = ref('')
const editDescription = ref('')
const editIconUrl = ref('')
const isSaving = ref(false)
const errorMessage = useNotificationMessage('error')
const actionMessage = useNotificationMessage('success', true)
const memberCount = ref<number | null>(null)

const shown = computed<TeamProfile | undefined>(
  () =>
    (profile.value ?? domainStore.profileOf(domainId.value)) as
      | TeamProfile
      | undefined,
)

const canEditProfile = computed(
  () => role.value === 'owner' || role.value === 'super_admin',
)

async function loadCount() {
  try {
    const list = await teamApi.members(domainId.value)
    memberCount.value = list.items.length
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
  isSaving.value = true
  errorMessage.value = ''
  actionMessage.value = ''
  try {
    const updated = await teamApi.updateProfile(domainId.value, {
      name: editName.value.trim() || undefined,
      description: editDescription.value.trim(),
      iconUrl: editIconUrl.value.trim() || undefined,
    })
    domainStore.putProfile(updated)
    isEditing.value = false
    actionMessage.value = 'team.profileSaved'
  } catch (error: unknown) {
    errorMessage.value = getApiErrorMessage(error)
  } finally {
    isSaving.value = false
  }
}

const quickLinks = [
  { labelKey: 'team.tabs.problems', path: '/problems' },
  { labelKey: 'team.tabs.contests', path: '/contests' },
  { labelKey: 'team.tabs.discussions', path: '/discussions' },
  { labelKey: 'team.tabs.blogs', path: '/blogs' },
]

onMounted(loadCount)
</script>

<template>
  <section class="page team-home">
    <div class="card team-home-card">
      <div class="team-home-head">
        <img
          v-if="shown?.iconUrl"
          class="team-home-icon"
          :src="shown.iconUrl"
          :alt="shown.name"
        >
        <span
          v-else
          class="team-home-icon team-home-icon--fallback"
        >{{ (shown?.name ?? 'T').slice(0, 1).toUpperCase() }}</span>
        <div class="team-home-meta">
          <h1>{{ shown?.name ?? domainId }}</h1>
          <p class="team-home-facts">
            <span class="mono team-home-uuid">{{ domainId }}</span>
            <span
              v-if="memberCount !== null"
              class="muted"
            >· {{ $t('team.memberCount', { n: memberCount }) }}</span>
            <span class="muted">· {{ $t('team.joinType') }}: {{ $t(shown?.joinType==='open' ? 'social.openJoin' : shown?.joinType==='invite' ? 'social.requestJoin' : 'social.closedJoin') }}</span>
            <span class="muted">· {{ $t(roleLabelKey(role)) }}</span>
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
        <label>
          {{ $t('team.iconUrl') }}
          <input
            v-model="editIconUrl"
            type="url"
            placeholder="https://…"
          >
        </label>
        <div class="button-row">
          <button
            class="primary"
            type="submit"
            :disabled="isSaving"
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

    <div class="team-home-links">
      <RouterLink
        v-for="link in quickLinks"
        :key="link.path"
        class="card team-home-link"
        :to="domainPath(link.path)"
      >
        {{ $t(link.labelKey) }}
        <span aria-hidden="true">→</span>
      </RouterLink>
    </div>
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

.team-home-links {
  display: grid;
  grid-template-columns: repeat(auto-fit, minmax(160px, 1fr));
  gap: 10px;
}

.team-home-link {
  display: flex;
  align-items: center;
  justify-content: space-between;
  padding: 14px 18px;
  text-decoration: none;
  font-weight: 550;
}

.team-home-link:hover {
  background: color-mix(in srgb, currentColor 4%, transparent);
}
</style>
