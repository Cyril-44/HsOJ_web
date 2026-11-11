<script setup lang="ts">
import { computed } from 'vue'
import { useRoute } from 'vue-router'
import { useDomain } from '../shared/domain/useDomain'
import { useDomainStore } from '../shared/domain/stores/domain'
import { roleLabelKey } from '../shared/domain/role-catalog'
import AvatarImage from '../features/file/AvatarImage.vue'

/**
 * 团队域布局：`/team/:teamUuid/*` 专属外壳。
 * 顶栏下方的横栏 = 六个选项卡（主页/题库/比赛/讨论/博客/用户管理）+
 * 右上角团队识别区（图标、名称、签名）。子路由页面与全域完全复用，
 * 不为团队维护第二份题库/比赛/讨论/博客代码。
 */
const route = useRoute()
const { profile, domainPath, role, teamUuid } = useDomain()
const domainStore = useDomainStore()

const shownProfile = computed(
  () => profile.value ?? domainStore.profileOf(teamUuid.value ?? ''),
)

const tabs = [
  { labelKey: 'team.tabs.home', path: '/home' },
  { labelKey: 'team.tabs.problems', path: '/problems' },
  { labelKey: 'team.tabs.problemSets', path: '/problem-sets' },
  { labelKey: 'team.tabs.contests', path: '/contests' },
  { labelKey: 'team.tabs.discussions', path: '/discussions' },
  { labelKey: 'team.tabs.blogs', path: '/blogs' },
  { labelKey: 'team.tabs.submissions', path: '/submissions' },
  { labelKey: 'team.tabs.members', path: '/members' },
]

function initials(name: string): string {
  return name.slice(0, 1).toUpperCase()
}

const teamName = computed(() => shownProfile.value?.name ?? teamUuid.value ?? '')
</script>

<template>
  <div class="team-layout">
    <div class="team-tabbar card">
      <nav class="team-tabs">
        <RouterLink
          v-for="tab in tabs"
          :key="tab.path"
          class="team-tab"
          :to="domainPath(tab.path)"
        >
          {{ $t(tab.labelKey) }}
        </RouterLink>
      </nav>
      <div class="team-identity">
        <AvatarImage :key="teamUuid" :source="shownProfile?.iconUrl" :label="teamName" class="team-identity-icon">
          <span class="team-identity-icon team-identity-icon--fallback">{{ initials(teamName) }}</span>
        </AvatarImage>
        <span class="team-identity-text">
          <strong class="team-identity-name">{{ teamName }}</strong>
          <span class="team-identity-signature">
            {{ shownProfile?.description || $t('team.noSignature') }}
          </span>
        </span>
        <span class="team-identity-role">{{ $t(roleLabelKey(role)) }}</span>
      </div>
    </div>
    <RouterView :key="route.fullPath" />
  </div>
</template>

<style scoped>
.team-layout {
  display: flex;
  flex-direction: column;
  gap: 16px;
}

.team-tabbar {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 16px;
  padding: 8px 16px;
  flex-wrap: wrap;
}

.team-tabs {
  display: flex;
  flex-wrap: wrap;
  gap: 4px;
}

.team-tab {
  padding: 8px 16px;
  border-radius: 8px;
  font-size: 14px;
  text-decoration: none;
  color: inherit;
  opacity: 0.8;
}

.team-tab:hover {
  background: color-mix(in srgb, currentColor 6%, transparent);
  opacity: 1;
}

.team-tab.router-link-active {
  background: color-mix(in srgb, #4c6ef5 12%, transparent);
  color: #4c6ef5;
  font-weight: 600;
  opacity: 1;
}

.team-identity {
  display: flex;
  align-items: center;
  gap: 10px;
  min-width: 0;
}

.team-identity-icon {
  width: 36px;
  height: 36px;
  border-radius: 10px;
  object-fit: cover;
  flex: none;
}

.team-identity-icon--fallback {
  display: inline-flex;
  align-items: center;
  justify-content: center;
  font-weight: 700;
  background: color-mix(in srgb, #4c6ef5 18%, transparent);
  color: #4c6ef5;
}

.team-identity-text {
  display: flex;
  flex-direction: column;
  min-width: 0;
}

.team-identity-name {
  font-size: 14px;
}

.team-identity-signature {
  font-size: 12px;
  opacity: 0.65;
  max-width: 240px;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}

.team-identity-role {
  font-size: 12px;
  opacity: 0.6;
  border: 1px solid color-mix(in srgb, currentColor 25%, transparent);
  border-radius: 999px;
  padding: 2px 10px;
  flex: none;
}
</style>
