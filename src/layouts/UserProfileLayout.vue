<script setup lang="ts">
import { computed, ref, watch } from 'vue'
import { useRoute } from 'vue-router'
import { authApi } from '../features/auth/api'
import type { PublicProfile } from '../features/auth/types'
import { useAuthStore } from '../features/auth/stores/auth'
import { usePageTitle } from '../shared/navigation/usePageTitle'

/**
 * 个人主页布局：结构对齐团队页——顶栏下方横栏导航
 * （主页 / 我出的题目 / 我发布的讨论 / 我的比赛 / 我写的博客 / 云盘）。
 * 「我的创作」「个人空间」导航项已移除，统一收口到这里；云盘是私密
 * 空间，只在看本人主页时出现；查看他人主页时其余页签同样可用，
 * 数据可见性由后端裁决。
 */
const route = useRoute()
const auth = useAuthStore()

const userId = computed(() => String(route.params.id ?? ''))
const isSelf = computed(() => auth.user?.id === userId.value)

const profile = ref<PublicProfile | null>(null)
const profileUserId = ref('')
usePageTitle(() => profile.value?.displayName)

const tabs = computed(() => {
  const list = [
    { labelKey: 'profile.tabs.home', path: 'profile' },
    { labelKey: 'profile.tabs.problems', path: 'problems' },
    { labelKey: 'profile.tabs.discussions', path: 'discussions' },
    { labelKey: 'profile.tabs.contests', path: 'contests' },
    { labelKey: 'profile.tabs.blogs', path: 'blogs' },
  ]
  if (isSelf.value)
    list.push(
      { labelKey: 'profile.tabs.drive', path: 'drive' },
      { labelKey: 'profile.tabs.settings', path: 'settings' },
    )
  return list
})

function tabTo(path: string): string {
  return `/users/${userId.value}/${path}`
}

const isOwnSettingsRoute = computed(
  () => isSelf.value && route.path.endsWith('/settings'),
)

watch(
  [userId, isOwnSettingsRoute],
  async ([id, skipOwnProfileFetch], _previousValues, onCleanup) => {
    let isCurrentRequest = true
    if (_previousValues?.[0] !== id && profileUserId.value !== id) {
      profile.value = null
    }
    onCleanup(() => {
      isCurrentRequest = false
    })
    if (skipOwnProfileFetch) {
      if (profileUserId.value !== id && auth.user) {
        profile.value = {
          userId: id,
          displayName: auth.user.displayName,
          bio: '',
          signature: '',
          avatarUrl: '',
          updatedAt: new Date().toISOString(),
        }
        profileUserId.value = id
      }
      return
    }
    const nextProfile = await authApi.publicProfile(id).catch(() => null)
    if (isCurrentRequest && nextProfile) {
      profile.value = nextProfile
      profileUserId.value = id
    }
  },
  { immediate: true },
)

watch(
  () => auth.user?.displayName,
  (displayName) => {
    if (
      !displayName ||
      !isOwnSettingsRoute.value ||
      profileUserId.value !== userId.value ||
      profile.value?.userId !== userId.value
    )
      return
    profile.value = { ...profile.value, displayName }
  },
)
</script>

<template>
  <div class="user-profile-layout">
    <div class="profile-tabbar card">
      <nav class="profile-tabs">
        <RouterLink
          v-for="tab in tabs"
          :key="tab.path"
          class="profile-tab"
          :to="tabTo(tab.path)"
        >
          {{ isSelf ? $t(tab.labelKey) : $t(`profile.tabs.other.${tab.path}`) }}
        </RouterLink>
      </nav>
      <div class="profile-identity">
        <span class="profile-identity-avatar">
          {{
            (profile?.displayName ?? userId.slice(0, 1))
              .slice(0, 1)
              .toUpperCase()
          }}
        </span>
        <span class="profile-identity-text">
          <strong>{{ profile?.displayName ?? userId.slice(0, 8) }}</strong>
          <span class="profile-identity-signature">
            {{ profile?.signature || $t('team.noSignature') }}
          </span>
        </span>
      </div>
    </div>
    <RouterView :key="route.fullPath" />
  </div>
</template>

<style scoped>
.user-profile-layout {
  display: flex;
  flex-direction: column;
  gap: 16px;
}

.profile-tabbar {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 16px;
  padding: 8px 16px;
  flex-wrap: wrap;
}

.profile-tabs {
  display: flex;
  flex-wrap: wrap;
  gap: 4px;
}

.profile-tab {
  padding: 8px 16px;
  border-radius: 8px;
  font-size: 14px;
  text-decoration: none;
  color: inherit;
  opacity: 0.8;
}

.profile-tab:hover {
  background: color-mix(in srgb, currentColor 6%, transparent);
  opacity: 1;
}

.profile-tab.router-link-active {
  background: color-mix(in srgb, #4c6ef5 12%, transparent);
  color: #4c6ef5;
  font-weight: 600;
  opacity: 1;
}

.profile-identity {
  display: flex;
  align-items: center;
  gap: 10px;
  min-width: 0;
}

.profile-identity-avatar {
  width: 36px;
  height: 36px;
  border-radius: 10px;
  display: inline-flex;
  align-items: center;
  justify-content: center;
  font-weight: 700;
  background: color-mix(in srgb, #4c6ef5 18%, transparent);
  color: #4c6ef5;
  flex: none;
}

.profile-identity-text {
  display: flex;
  flex-direction: column;
  min-width: 0;
}

.profile-identity-signature {
  font-size: 12px;
  opacity: 0.65;
  max-width: 240px;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}
</style>
