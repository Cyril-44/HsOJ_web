<script setup lang="ts">
import { useNotificationMessage } from '../shared/notifications/notifications'
import { computed, onMounted, ref } from 'vue'
import { useAuthStore } from '../features/auth/stores/auth'
import { getApiErrorMessage } from '../shared/api/http'
import { platformApi } from '../shared/api/platform'
import { useDomainStore } from '../shared/domain/stores/domain'
import { domainApi } from '../shared/domain/api'
import { GLOBAL_DOMAIN_ID } from '../shared/domain/types'
import MarkdownRenderer from '../shared/components/MarkdownRenderer.vue'
import MarkdownEditor from '../shared/components/MarkdownEditor.vue'

const auth = useAuthStore()
const domainStore = useDomainStore()
const health = ref<unknown>(null)
const errorMessage = useNotificationMessage('error')
const isLoading = ref(true)

/* ---- 站点主页 Markdown 简介（根域档案 description，管理员可编辑） ---- */
const intro = computed(() => domainStore.profileOf(GLOBAL_DOMAIN_ID)?.description ?? '')
const isPlatformAdmin = computed(() => auth.user?.role === 'admin')
const isEditingIntro = ref(false)
const introDraft = ref('')
const isSavingIntro = ref(false)
const introError = useNotificationMessage('error')

function beginEditIntro() {
  introDraft.value = intro.value
  isEditingIntro.value = true
}

async function saveIntro() {
  isSavingIntro.value = true
  introError.value = ''
  try {
    const updated = await domainApi.updateProfile(GLOBAL_DOMAIN_ID, {
      description: introDraft.value,
    })
    domainStore.putProfile({ ...updated, kind: 'global' })
    isEditingIntro.value = false
  } catch (error: unknown) {
    introError.value = getApiErrorMessage(error)
  } finally {
    isSavingIntro.value = false
  }
}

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

onMounted(() => {
  void loadHealth()
  void domainStore.ensureProfile(GLOBAL_DOMAIN_ID)
})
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
          {{ $t('home.heroSubtitle') }}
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

    <!-- 站点简介（根域 Markdown 块，平台管理员可编辑） -->
    <div
      v-if="intro || isPlatformAdmin"
      class="card home-intro"
    >
      <div class="home-intro-head">
        <h2>{{ $t('domain.introTitle') }}</h2>
        <button
          v-if="isPlatformAdmin && !isEditingIntro"
          class="secondary"
          type="button"
          @click="beginEditIntro"
        >
          {{ $t('common.edit') }}
        </button>
      </div>
      <MarkdownRenderer
        v-if="intro && !isEditingIntro"
        :source="intro"
      />
      <p
        v-else-if="!intro && !isEditingIntro"
        class="muted"
      >
        {{ $t('domain.introEmpty') }}
      </p>
      <div
        v-else
        class="home-intro-editor"
      >
        <MarkdownEditor v-model="introDraft" />

        <div class="button-row">
          <button
            class="primary"
            type="button"
            :disabled="isSavingIntro"
            @click="saveIntro"
          >
            {{ $t('common.save') }}
          </button>
          <button
            class="secondary"
            type="button"
            @click="isEditingIntro = false"
          >
            {{ $t('common.cancel') }}
          </button>
        </div>
      </div>
    </div>

    <div class="metadata-grid card">
      <div>
        <span>{{ $t('home.apiHealth') }}</span><strong>{{
          isLoading ? $t('common.loading') : errorMessage || $t('home.apiOk')
        }}</strong>
      </div>
      <div>
        <span>{{ $t('home.loginState') }}</span><strong>{{
          auth.isAuthenticated ? auth.user?.displayName : $t('home.notLoggedIn')
        }}</strong>
      </div>
      <div><span>{{ $t('home.judgeLanguages') }}</span><strong>Python 3 / Go / C++17</strong></div>
      <div><span>{{ $t('home.revisionModel') }}</span><strong>{{ $t('home.revisionModelItems') }}</strong></div>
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
        <strong>{{ $t('home.quick.problems.title') }}</strong><span>{{ $t('home.quick.problems.desc') }}</span>
      </RouterLink>
      <RouterLink
        class="card quick-card"
        to="/submissions"
      >
        <strong>{{ $t('home.quick.submissions.title') }}</strong><span>{{ $t('home.quick.submissions.desc') }}</span>
      </RouterLink>
      <RouterLink
        class="card quick-card"
        to="/teams"
      >
        <strong>{{ $t('home.quick.teams.title') }}</strong><span>{{ $t('home.quick.teams.desc') }}</span>
      </RouterLink>
      <RouterLink
        class="card quick-card"
        to="/workspace"
      >
        <strong>{{ $t('home.quick.workspace.title') }}</strong><span>{{ $t('home.quick.workspace.desc') }}</span>
      </RouterLink>
    </div>
  </section>
</template>

<style scoped>
.home-intro-head {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 12px;
  margin-bottom: 8px;
}

.home-intro-editor {
  display: flex;
  flex-direction: column;
  gap: 10px;
}
</style>
