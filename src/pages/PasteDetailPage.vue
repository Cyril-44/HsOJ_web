<script setup lang="ts">
import { computed, onBeforeUnmount, onMounted, ref, watch } from 'vue'
import { NSwitch } from 'naive-ui'
import { useRoute, useRouter } from 'vue-router'
import { pasteApi, type Paste, type Page } from '../features/social/api'
import { useAuthStore } from '../features/auth/stores/auth'
import MarkdownEditor from '../shared/components/MarkdownEditor.vue'
import MarkdownRenderer from '../shared/components/MarkdownRenderer.vue'
import PaginationBar from '../shared/components/PaginationBar.vue'
import ConfirmDialog from '../shared/components/ConfirmDialog.vue'
import { getApiErrorMessage } from '../shared/api/http'
import { useNotificationMessage } from '../shared/notifications/notifications'
const route = useRoute(),
  router = useRouter(),
  auth = useAuthStore()
const id = computed(() =>
  route.params.id ? String(route.params.id) : undefined,
)
const current = ref<Paste>(),
  body = ref(''),
  isPublic = ref(false),
  editing = ref(!id.value),
  loading = ref(false),
  saving = ref(false)
const history = ref<Page<Paste>>(),
  preview = ref<Paste>(),
  historyOpen = ref(false)
const error = useNotificationMessage('error')
const confirmation = ref<InstanceType<typeof ConfirmDialog>>()
const canEdit = computed(
  () => !id.value || current.value?.ownerId === auth.user?.id,
)
let generation = 0
onBeforeUnmount(() => generation++)
async function load() {
  const version = ++generation
  current.value = undefined
  preview.value = undefined
  history.value = undefined
  historyOpen.value = false
  loading.value = true
  try {
    if (id.value) {
      const item = await pasteApi.detail(id.value)
      if (version !== generation) return
      current.value = item
      body.value = item.body
      isPublic.value = item.isPublic
      editing.value = false
    } else {
      body.value = ''
      isPublic.value = false
      editing.value = true
    }
  } catch (cause) {
    if (version === generation) error.value = getApiErrorMessage(cause)
  } finally {
    if (version === generation) loading.value = false
  }
}
async function save(restoreVersion?: number) {
  if (saving.value || !canEdit.value) return
  const version = generation
  saving.value = true
  try {
    const item = await pasteApi.save(
      id.value,
      restoreVersion
        ? { expectedVersion: current.value?.version ?? 0, restoreVersion }
        : {
            expectedVersion: current.value?.version ?? 0,
            body: body.value,
            isPublic: isPublic.value,
          },
    )
    if (version !== generation) return
    current.value = item
    body.value = item.body
    isPublic.value = item.isPublic
    editing.value = false
    preview.value = undefined
    if (!id.value) await router.replace(`/pastebin/${item.id}`)
    else if (historyOpen.value) await loadHistory(1)
  } catch (cause) {
    if (version === generation) error.value = getApiErrorMessage(cause)
  } finally {
    saving.value = false
  }
}
async function loadHistory(page = 1) {
  try {
    if (!id.value) return
    const version = generation
    const result = await pasteApi.history(id.value, page)
    if (version === generation) history.value = result
  } catch (cause) {
    error.value = getApiErrorMessage(cause)
  }
}
async function showVersion(version: number) {
  if (!id.value) return
  const run = generation
  try {
    const item = await pasteApi.detail(id.value, version)
    if (run === generation) preview.value = item
  } catch (cause) {
    error.value = getApiErrorMessage(cause)
  }
}
watch(id, load)
onMounted(load)
function beginEdit() {
  editing.value = true
  preview.value = undefined
}
function cancelEdit() {
  editing.value = false
  body.value = current.value?.body ?? ''
  isPublic.value = current.value?.isPublic ?? false
}
function toggleHistory() {
  historyOpen.value = !historyOpen.value
  if (historyOpen.value) void loadHistory()
}
</script>
<template>
  <section
    class="page paste-detail"
    :aria-busy="saving"
  >
    <div class="page-heading">
      <RouterLink to="/pastebin">
        ← {{ $t('nav.pastebin') }}
      </RouterLink>
      <h1>{{ id ? `#${id.slice(0, 8)}` : $t('social.newPaste') }}</h1>
      <span
        v-if="current"
        class="muted"
      >v{{ current.version }}</span>
    </div>
    <div
      v-if="loading"
      class="card"
      role="status"
    >
      {{ $t('common.loading') }}
    </div>
    <template v-else-if="current || !id">
      <div class="card paste-actions">
        <template v-if="canEdit">
          <button
            v-if="!editing"
            @click="beginEdit"
          >
            {{ $t('common.edit') }}
          </button><template v-else>
            <label>{{ $t('social.public') }}
              <NSwitch
                v-model:value="isPublic"
                :disabled="saving"
              /></label><button
              class="primary"
              :disabled="saving || !body.trim()"
              @click="save()"
            >
              {{ $t('common.save') }}
            </button><button
              v-if="id"
              :disabled="saving"
              @click="cancelEdit"
            >
              {{ $t('common.cancel') }}
            </button>
          </template>
        </template>
        <button
          v-if="id"
          :disabled="saving"
          @click="toggleHistory"
        >
          {{ $t('social.history') }}
        </button>
      </div>
      <div
        class="paste-layout"
        :class="{ 'with-history': historyOpen }"
      >
        <aside
          v-if="historyOpen"
          class="card paste-history"
        >
          <button
            v-for="item in history?.items"
            :key="item.version"
            class="history-row"
            @click="showVersion(item.version)"
          >
            <strong>#{{ item.version }}</strong><time>{{
              new Date(item.updatedAt).toLocaleString()
            }}</time>
          </button><PaginationBar
            v-if="history"
            :page="history.page"
            :pages="Math.ceil(history.total / history.pageSize)"
            :total="history.total"
            @update:page="loadHistory"
          />
        </aside>
        <article
          class="card paste-body"
          :inert="saving || undefined"
        >
          <template v-if="preview">
            <div class="preview-heading">
              <span>{{ $t('social.history') }} #{{ preview.version }}</span><button
                v-if="canEdit"
                :disabled="saving"
                @click="confirmation?.show()"
              >
                {{ $t('common.restore') }}
              </button><button @click="preview = undefined">
                {{ $t('common.close') }}
              </button>
            </div>
            <MarkdownRenderer :source="preview.body" />
          </template>
          <MarkdownEditor
            v-else-if="editing"
            v-model="body"
            height="min(65vh, 650px)"
          />
          <MarkdownRenderer
            v-else
            :source="current?.body ?? ''"
          />
        </article>
      </div>
      <ConfirmDialog
        ref="confirmation"
        :title="$t('common.restore')"
        :message="$t('social.restorePaste')"
        @confirm="preview && save(preview.version)"
      />
    </template>
    <button
      v-else
      @click="load"
    >
      {{ $t('common.retry') }}
    </button>
  </section>
</template>
<style scoped>
.paste-actions {
  display: flex;
  align-items: center;
  gap: 8px;
  flex-wrap: wrap;
  padding: 10px 14px;
}
.paste-actions label {
  display: flex;
  align-items: center;
  gap: 12px;
  margin-right: auto;
}
.paste-layout {
  display: grid;
  min-width: 0;
  gap: 12px;
}
.with-history {
  grid-template-columns: 250px minmax(0, 1fr);
}
.paste-history {
  align-self: start;
  position: sticky;
  top: 72px;
  max-height: 75vh;
  overflow: auto;
  padding: 8px;
}
.history-row {
  width: 100%;
  display: flex;
  flex-direction: column;
  gap: 3px;
  padding: 8px;
  text-align: left;
}
.history-row time {
  color: var(--muted);
  font-size: 11px;
}
.history-row {
  transition:
    background-color 140ms,
    box-shadow 140ms;
}
.history-row:hover,
.history-row:focus-visible {
  background: var(--primary-soft);
  box-shadow: inset 3px 0 var(--primary);
}
.paste-body {
  min-width: 0;
}
.preview-heading {
  display: flex;
  align-items: center;
  gap: 8px;
  border-bottom: 1px solid var(--border);
  padding-bottom: 10px;
  margin-bottom: 14px;
}
.preview-heading span {
  margin-right: auto;
}
@media (max-width: 720px) {
  .with-history {
    grid-template-columns: 1fr;
  }
  .paste-history {
    position: static;
    max-height: 200px;
  }
}
</style>
