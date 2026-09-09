<script setup lang="ts">
import { onMounted, ref } from 'vue'
import { useAuthStore } from '../features/auth/stores/auth'
import { getApiErrorMessage } from '../shared/api/http'
import { platformApi } from '../shared/api/platform'

const auth = useAuthStore()
const health = ref<unknown>(null)
const errorMessage = ref('')
const isLoading = ref(true)

async function loadHealth() {
  isLoading.value = true
  errorMessage.value = ''
  try {
    health.value = await platformApi.health()
  } catch (error: unknown) {
    errorMessage.value = getApiErrorMessage(error)
  } finally {
    isLoading.value = false
  }
}

onMounted(loadHealth)
</script>

<template>
  <section class="page home-page">
    <div class="hero card">
      <div>
        <p class="eyebrow">
          Online Judge
        </p>
        <h1>HsOJ</h1>
        <p class="muted">
          面向算法学习与在线评测的操作台：题目修订、测试数据、授权、代码提交、实时评测结果与团队协作。
        </p>
      </div>
      <div class="hero-actions">
        <RouterLink
          v-if="!auth.isAuthenticated"
          class="primary"
          to="/login"
        >
          {{
            $t('common.login')
          }}
        </RouterLink>
        <RouterLink
          v-else
          class="primary"
          to="/problems"
        >
          {{
            $t('problem.list')
          }}
        </RouterLink>
        <RouterLink
          class="secondary"
          to="/submissions"
        >
          {{
            $t('nav.submissions')
          }}
        </RouterLink>
      </div>
    </div>

    <div class="metadata-grid card">
      <div>
        <span>API 健康</span><strong>{{
          isLoading ? $t('common.loading') : errorMessage || '可用'
        }}</strong>
      </div>
      <div>
        <span>登录状态</span><strong>{{
          auth.isAuthenticated ? auth.user?.displayName : '未登录'
        }}</strong>
      </div>
      <div><span>评测语言</span><strong>Python 3 / Go / C++17</strong></div>
      <div><span>修订模型</span><strong>题目 / 测试数据 / 提交</strong></div>
    </div>

    <pre
      v-if="health !== null"
      class="card mono raw-json"
    >{{
      JSON.stringify(health, null, 2)
    }}</pre>
    <div class="quick-grid">
      <RouterLink
        class="card quick-card"
        to="/problems"
      >
        <strong>题目库</strong><span>浏览、创建和修订题目</span>
      </RouterLink>
      <RouterLink
        class="card quick-card"
        to="/submissions"
      >
        <strong>提交记录</strong><span>查看测试点与实时状态</span>
      </RouterLink>
      <RouterLink
        class="card quick-card"
        to="/teams"
      >
        <strong>团队</strong><span>创建团队并添加成员</span>
      </RouterLink>
      <RouterLink
        class="card quick-card"
        to="/workspace"
      >
        <strong>个人空间</strong><span>工作区与安全下载</span>
      </RouterLink>
    </div>
  </section>
</template>
