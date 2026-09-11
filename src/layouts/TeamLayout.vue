<script setup lang="ts">
import { useDomain } from '../shared/domain/useDomain'
import { roleLabelKey } from '../shared/domain/role-catalog'

/**
 * 团队域布局：`/team/:teamUuid/*` 专属外壳。
 * 子路由页面与全域完全复用；本布局只负责团队上下文导航
 * （题目/比赛/讨论/博客 + 成员权限管理）。
 */
const { profile, domainPath, role, teamUuid } = useDomain()

const sections = [
  { labelKey: 'problem.list', path: '/problems' },
  { labelKey: 'contest.list', path: '/contests' },
  { labelKey: 'discussion.title', path: '/discussions' },
  { labelKey: 'article.title', path: '/articles' },
  { labelKey: 'permissions.panelTitle', path: '/permissions' },
]
</script>

<template>
  <div class="team-layout">
    <header class="team-header card">
      <div>
        <p class="eyebrow">
          {{ $t('domain.team') }}
        </p>
        <h2>{{ profile?.name ?? teamUuid }}</h2>
      </div>
      <span class="team-role">{{ $t(roleLabelKey(role)) }}</span>
    </header>
    <nav class="team-nav">
      <RouterLink
        v-for="section in sections"
        :key="section.path"
        class="team-nav-link"
        :to="domainPath(section.path)"
      >
        {{ $t(section.labelKey) }}
      </RouterLink>
    </nav>
    <RouterView />
  </div>
</template>

<style scoped>
.team-layout {
  display: flex;
  flex-direction: column;
  gap: 16px;
}

.team-header {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 16px;
  padding: 16px 20px;
}

.team-role {
  font-size: 13px;
  opacity: 0.75;
}

.team-nav {
  display: flex;
  flex-wrap: wrap;
  gap: 8px;
}

.team-nav-link {
  padding: 6px 14px;
  border-radius: 999px;
  font-size: 14px;
  text-decoration: none;
  border: 1px solid color-mix(in srgb, currentColor 20%, transparent);
}

.team-nav-link.router-link-active {
  font-weight: 600;
  border-color: currentColor;
}
</style>
