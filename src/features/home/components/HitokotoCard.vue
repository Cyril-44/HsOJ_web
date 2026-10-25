<script setup lang="ts">
import { onBeforeUnmount, onMounted, ref } from 'vue'
import { fetchHitokoto, type Hitokoto } from '../api'

const quote = ref<Hitokoto>()
const loading = ref(false)
const failed = ref(false)
let controller: AbortController | undefined

async function refresh() {
  if (loading.value) return
  loading.value = true
  failed.value = false
  const request = new AbortController()
  controller = request
  const timeout = window.setTimeout(() => request.abort(), 8000)
  try {
    quote.value = await fetchHitokoto(request.signal)
  } catch {
    if (controller === request) failed.value = true
  } finally {
    window.clearTimeout(timeout)
    if (controller === request) loading.value = false
  }
}

onMounted(() => {
  void refresh()
})
onBeforeUnmount(() => {
  const request = controller
  controller = undefined
  request?.abort()
})
</script>

<template>
  <section
    class="card hitokoto-card"
    :aria-label="$t('home.hitokoto')"
    :aria-busy="loading"
  >
    <header class="home-card-heading">
      <h2>{{ $t('home.hitokoto') }}</h2>
      <button
        class="home-tool-button"
        type="button"
        :disabled="loading"
        :aria-label="$t('home.refreshQuote')"
        :title="$t('home.refreshQuote')"
        @click="refresh"
      >
        <svg
          width="17"
          height="17"
          viewBox="0 0 24 24"
          fill="none"
          stroke="currentColor"
          stroke-width="1.7"
          aria-hidden="true"
        >
          <path d="M20 7v5h-5M4 17v-5h5" />
          <path d="M6.1 7a7 7 0 0 1 11.7-1L20 9M4 15l2.2 3A7 7 0 0 0 18 17" />
        </svg>
      </button>
    </header>
    <blockquote
      v-if="quote"
      class="hitokoto-text"
    >
      <p>{{ quote.text }}</p>
      <footer v-if="quote.author || quote.source">
        — {{ quote.author
        }}<cite v-if="quote.source">《{{ quote.source }}》</cite>
      </footer>
    </blockquote>
    <p
      v-else
      class="home-card-empty"
      role="status"
    >
      {{ loading ? $t('common.loading') : $t('home.quoteUnavailable') }}
    </p>
    <p
      v-if="quote && failed"
      class="quote-error"
      role="status"
    >
      {{ $t('home.quoteUnavailable') }}
    </p>
  </section>
</template>

<style scoped>
.hitokoto-text {
  margin: 20px 0 4px;
}
.hitokoto-text p {
  margin: 0;
  font-size: 1.02rem;
  line-height: 1.9;
  overflow-wrap: anywhere;
}
.hitokoto-text footer {
  margin-top: 16px;
  color: var(--muted);
  font-size: 0.82rem;
  text-align: right;
  line-height: 1.7;
  overflow-wrap: anywhere;
}
.hitokoto-text cite {
  font-style: normal;
}
.quote-error {
  margin: 12px 0 0;
  color: var(--muted);
  font-size: 0.8rem;
}
</style>
