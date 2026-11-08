<script setup lang="ts">
import { computed, onMounted, ref } from 'vue'
import { useAuthStore } from '../features/auth/stores/auth'
import { getApiErrorMessage } from '../shared/api/http'
import { domainApi } from '../shared/domain/api'
import { GLOBAL_DOMAIN_ID, type DomainProfile } from '../shared/domain/types'
import MarkdownRenderer from '../shared/components/MarkdownRenderer.vue'
import HitokotoCard from '../features/home/components/HitokotoCard.vue'
import CountdownCard from '../features/home/components/CountdownCard.vue'
import HomeEditDialog from '../features/home/components/HomeEditDialog.vue'

const auth = useAuthStore()
const profile = ref<DomainProfile>()
const loading = ref(true)
const error = ref('')
const editor = ref<InstanceType<typeof HomeEditDialog>>()
const canEdit = computed(() => auth.user?.role === 'admin')
const showHitokoto = import.meta.env.VITE_HITOKOTO_ENABLED !== 'false'

async function load() {
  loading.value = true
  error.value = ''
  try {
    profile.value = await domainApi.profile(GLOBAL_DOMAIN_ID)
  } catch (cause) {
    error.value = getApiErrorMessage(cause)
  } finally {
    loading.value = false
  }
}

onMounted(() => {
  void load()
})
</script>

<template>
  <section class="page home-page">
    <article class="card home-intro">
      <header class="home-intro-heading">
        <h1>HsOJ</h1>
        <button
          v-if="canEdit"
          class="home-tool-button home-edit-button"
          type="button"
          :disabled="loading || !profile"
          @click="editor?.show()"
        >
          <svg
            width="16"
            height="16"
            viewBox="0 0 24 24"
            fill="none"
            stroke="currentColor"
            stroke-width="1.7"
            aria-hidden="true"
          >
            <path d="m15 5 4 4M4 20l4-1L20 7a2.8 2.8 0 0 0-4-4L4 15z" />
          </svg>
          {{ $t('home.edit') }}
        </button>
      </header>
      <p
        v-if="loading"
        class="home-card-empty"
        role="status"
      >
        {{ $t('common.loading') }}
      </p>
      <div
        v-else-if="error"
        class="home-load-error"
        role="alert"
      >
        <p>{{ $t('home.introUnavailable') }}</p>
        <button
          class="secondary"
          type="button"
          @click="load"
        >
          {{ $t('common.retry') }}
        </button>
      </div>
      <MarkdownRenderer
        v-else-if="profile?.description"
        :source="profile.description"
      />
      <p
        v-else
        class="home-default-intro"
      >
        {{ $t('home.subtitle') }}
      </p>
    </article>
    <aside class="home-sidebar">
      <HitokotoCard v-if="showHitokoto" />
      <CountdownCard
        :events="profile?.countdowns ?? []"
        :loading="loading"
        :failed="!!error"
      />
    </aside>
    <HomeEditDialog
      v-if="canEdit && profile"
      ref="editor"
      :profile="profile"
      @saved="profile = $event"
    />
  </section>
</template>

<style scoped>
.home-page {
  display: grid;
  grid-template-columns: minmax(0, 1fr) 320px;
  align-items: start;
  gap: 24px;
}
.home-intro {
  min-width: 0;
  padding: 32px;
}
.home-intro-heading {
  display: flex;
  align-items: center;
  justify-content: space-between;
  flex-wrap: wrap;
  gap: 12px;
  margin-bottom: 24px;
}
.home-intro-heading h1 {
  margin: 0;
  font-size: clamp(2rem, 4vw, 2.75rem);
  line-height: 1.1;
  letter-spacing: -0.055em;
  font-weight: 750;
}
.home-default-intro {
  margin: 0;
  color: var(--muted);
  line-height: 1.9;
}
.home-sidebar {
  display: grid;
  gap: 20px;
  min-width: 0;
}
.home-load-error {
  color: var(--muted);
}
.home-page :deep(.home-card-heading) {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 10px;
  min-height: 28px;
}
.home-page :deep(.home-card-heading h2) {
  margin: 0;
  font-size: 1rem;
  font-weight: 650;
}
.home-page :deep(.home-card-empty) {
  margin: 20px 0 4px;
  color: var(--muted);
  line-height: 1.8;
  font-size: 0.9rem;
}
.home-page :deep(.home-tool-button) {
  display: inline-flex;
  align-items: center;
  justify-content: center;
  gap: 6px;
  padding: 7px 9px;
  background: transparent;
  color: var(--muted);
  border: 1px solid transparent;
  border-radius: 6px;
  font-size: 0.85rem;
  cursor: pointer;
}
.home-page :deep(.home-tool-button:hover:not(:disabled)) {
  background: var(--primary-soft);
  color: var(--primary);
}
.home-page :deep(.home-tool-button:focus-visible) {
  outline: 2px solid var(--primary);
  outline-offset: 2px;
}
.home-page :deep(.home-tool-button:disabled) {
  opacity: 0.5;
  cursor: not-allowed;
}
@media (max-width: 960px) {
  .home-page {
    grid-template-columns: minmax(0, 1fr) 280px;
    gap: 18px;
  }
  .home-intro {
    padding: 26px;
  }
}
@media (max-width: 720px) {
  .home-page {
    grid-template-columns: minmax(0, 1fr);
  }
  .home-intro {
    padding: 24px;
  }
}
</style>
