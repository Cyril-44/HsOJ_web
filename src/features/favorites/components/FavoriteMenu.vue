<script setup lang="ts">
import { computed, onUnmounted, ref, watch } from 'vue'
import { useRoute, useRouter } from 'vue-router'
import { useI18n } from 'vue-i18n'
import { useAuthStore } from '../../auth/stores/auth'
import { classifyFavoritePath, favoritesApi, isSafeFavoritePath } from '../api'

const route = useRoute()
const router = useRouter()
const auth = useAuthStore()
const { t } = useI18n()
const open = ref(false)
const busy = ref(false)
const saved = ref(false)
const statusKnown = ref(false)
const error = ref('')
const panel = ref<HTMLElement>()
const trigger = ref<HTMLButtonElement>()
const path = computed(() => route.fullPath)
const safe = computed(() => isSafeFavoritePath(path.value))
let requestVersion = 0

watch([path, () => auth.user?.id], () => {
  requestVersion += 1
  saved.value = false
  statusKnown.value = false
  open.value = false
  busy.value = false
  error.value = ''
})

async function toggleMenu() {
  if (open.value) {
    open.value = false
    return
  }
  open.value = true
  error.value = ''
  if (!safe.value) return
  const version = ++requestVersion
  const requestedPath = path.value
  const userId = auth.user?.id
  busy.value = true
  try {
    const result = await favoritesApi.status(requestedPath)
    if (
      version === requestVersion &&
      requestedPath === path.value &&
      userId === auth.user?.id
    ) {
      saved.value = result.saved
      statusKnown.value = true
    }
  } catch {
    if (version === requestVersion) error.value = t('favorites.loadFailed')
  } finally {
    if (version === requestVersion) busy.value = false
  }
}

async function retryStatus() {
  if (!open.value || busy.value || !safe.value) return
  error.value = ''
  const version = ++requestVersion
  const requestedPath = path.value
  const userId = auth.user?.id
  busy.value = true
  try {
    const result = await favoritesApi.status(requestedPath)
    if (
      version === requestVersion &&
      requestedPath === path.value &&
      userId === auth.user?.id
    ) {
      saved.value = result.saved
      statusKnown.value = true
    }
  } catch {
    if (version === requestVersion) error.value = t('favorites.loadFailed')
  } finally {
    if (version === requestVersion) busy.value = false
  }
}

async function toggleSaved() {
  if (!safe.value || busy.value || !statusKnown.value) return
  const requestedPath = path.value
  const userId = auth.user?.id
  const version = ++requestVersion
  busy.value = true
  error.value = ''
  try {
    const result = await favoritesApi.save({
      path: requestedPath,
      title: document.title.trim() || t('favorites.untitled'),
      category: classifyFavoritePath(requestedPath),
      saved: !saved.value,
    })
    if (
      version === requestVersion &&
      requestedPath === path.value &&
      userId === auth.user?.id
    )
      saved.value = result.saved
  } catch {
    if (version === requestVersion) error.value = t('favorites.saveFailed')
  } finally {
    if (version === requestVersion) busy.value = false
  }
}

function onOutside(event: PointerEvent) {
  if (open.value && !panel.value?.contains(event.target as Node))
    open.value = false
}
function onKeydown(event: KeyboardEvent) {
  if (event.key === 'Escape' && open.value) {
    open.value = false
    trigger.value?.focus()
  }
}
document.addEventListener('pointerdown', onOutside)
document.addEventListener('keydown', onKeydown)
onUnmounted(() => {
  requestVersion += 1
  document.removeEventListener('pointerdown', onOutside)
  document.removeEventListener('keydown', onKeydown)
})
</script>

<template>
  <div ref="panel" class="favorite-menu">
    <button
      ref="trigger"
      class="icon-button favorite-trigger"
      type="button"
      :title="$t('favorites.title')"
      :aria-label="$t('favorites.title')"
      aria-haspopup="dialog"
      :aria-expanded="open"
      @click="toggleMenu"
    >
      <svg viewBox="0 0 24 24" :class="{ filled: saved }" aria-hidden="true">
        <path
          d="m12 3 2.75 5.57 6.15.9-4.45 4.34 1.05 6.12L12 17.04l-5.5 2.89 1.05-6.12L3.1 9.47l6.15-.9L12 3Z"
        />
      </svg>
    </button>
    <section
      v-if="open"
      class="favorite-popover"
      role="dialog"
      :aria-label="$t('favorites.title')"
    >
      <template v-if="safe">
        <p v-if="busy" role="status">{{ $t('favorites.loading') }}</p>
        <button
          v-else-if="!statusKnown"
          class="favorite-action"
          type="button"
          @click="retryStatus"
        >
          {{ $t('favorites.retryStatus') }}
        </button>
        <button
          v-else
          class="favorite-action"
          type="button"
          @click="toggleSaved"
        >
          {{
            saved ? $t('favorites.removeCurrent') : $t('favorites.addCurrent')
          }}
        </button>
      </template>
      <p v-else class="favorite-hint">{{ $t('favorites.unavailable') }}</p>
      <p v-if="error" class="favorite-error" role="alert">{{ error }}</p>
      <button
        class="favorite-action favorite-open"
        type="button"
        @click="router.push('/user/mine/favorites')"
      >
        {{ $t('favorites.open') }}
      </button>
    </section>
  </div>
</template>

<style scoped>
.favorite-menu {
  position: relative;
}
.favorite-trigger svg {
  width: 19px;
  height: 19px;
  fill: none;
  stroke: currentColor;
  stroke-width: 1.7;
  stroke-linecap: round;
  stroke-linejoin: round;
}
.favorite-trigger svg.filled {
  fill: currentColor;
}
.favorite-popover {
  position: absolute;
  z-index: 20;
  top: calc(100% + 9px);
  right: 0;
  width: 220px;
  padding: 10px;
  border: 1px solid var(--border);
  border-radius: 10px;
  background: var(--surface);
  box-shadow: var(--shadow);
}
.favorite-popover p {
  margin: 4px 6px 10px;
  color: var(--muted);
  font-size: 0.88rem;
}
.favorite-popover .favorite-error {
  color: var(--danger, #c33);
}
.favorite-action {
  display: block;
  width: 100%;
  padding: 9px 8px;
  border: 0;
  border-radius: 7px;
  background: transparent;
  text-align: left;
  cursor: pointer;
}
.favorite-action:hover,
.favorite-action:focus-visible {
  color: var(--primary);
  background: color-mix(in srgb, var(--primary) 10%, transparent);
  outline-color: var(--primary);
}
.favorite-open {
  border-top: 1px solid var(--border);
  border-radius: 0;
  margin-top: 5px;
}
</style>
