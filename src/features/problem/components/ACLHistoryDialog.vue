<script setup lang="ts">
import { nextTick, ref, watch } from 'vue'
import { useI18n } from 'vue-i18n'
import type { ProblemACLRevision, ProblemGrant, ProblemGrantPermission } from '../types'
type ACLRevision = Omit<ProblemACLRevision, 'items'> & {
  items?: Array<Omit<ProblemGrant, 'problemId' | 'permission'> & {
    permission: ProblemGrantPermission | 'batch_test'
  }>
}
import IconButton from '../../../shared/components/IconButton.vue'
import { getApiErrorMessage } from '../../../shared/api/http'
const props = defineProps<{
  open: boolean
  slug: string
  resource?: 'problem' | 'contest'
  history: (
    id: string,
    page: number,
  ) => Promise<{ items: ACLRevision[]; total: number }>
  detail: (id: string, revision: string) => Promise<ACLRevision>
}>()
const emit = defineEmits<{ close: [] }>()
const { t } = useI18n()
const dialog = ref<HTMLDialogElement>()
const entries = ref<ACLRevision[]>([]),
  selected = ref<ACLRevision>()
const page = ref(1),
  total = ref(0),
  busy = ref(false),
  error = ref('')
let generation = 0,
  inspection = 0
async function inspect(id: string) {
  const run = ++inspection
  error.value = ''
  if (selected.value?.id !== id) selected.value = undefined
  try {
    const result = await props.detail(props.slug, id)
    if (run === inspection && props.open) selected.value = result
  } catch (cause) {
    if (run === inspection) error.value = getApiErrorMessage(cause)
  }
}
async function load() {
  const run = ++generation
  busy.value = true
  error.value = ''
  try {
    const selectedId = selected.value?.id
    const result = await props.history(props.slug, page.value)
    if (run !== generation || !props.open) return
    entries.value = result.items
    total.value = result.total
    if (result.items[0])
      await inspect(
        result.items.some((entry) => entry.id === selectedId)
          ? selectedId!
          : result.items[0].id,
      )
  } catch (cause) {
    if (run === generation) error.value = getApiErrorMessage(cause)
  } finally {
    if (run === generation) busy.value = false
  }
}
function turn(delta: number) {
  page.value += delta
  void load()
}
watch(
  [() => props.open, () => props.slug],
  async ([open]) => {
    generation++
    inspection++
    selected.value = undefined
    if (open) {
      page.value = 1
      await nextTick()
      if (!dialog.value?.open) dialog.value?.showModal()
      void load()
    } else dialog.value?.close()
  },
  { immediate: true },
)
</script>
<template>
  <dialog
    ref="dialog"
    :aria-label="t('problemScope.aclHistory')"
    class="acl-history"
    @cancel.prevent="emit('close')"
  >
    <header>
      <h2>{{ t('problemScope.aclHistory') }}</h2>
      <IconButton @click="emit('close')" />
    </header>
    <p v-if="error" role="alert">
      {{ error }}
      <button type="button" :disabled="busy" @click="load">
        {{ t('common.retry') }}
      </button>
    </p>
    <div class="history-columns">
      <nav class="history-list">
        <button
          v-for="entry in entries"
          :key="entry.id"
          type="button"
          :class="{ selected: selected?.id === entry.id }"
          @click="inspect(entry.id)"
        >
          <strong>#{{ entry.revision }} · {{ entry.reason }}</strong
          ><small>{{ new Date(entry.createdAt).toLocaleString() }}</small>
        </button>
        <div class="history-pages">
          <IconButton
            icon="previous"
            :disabled="page <= 1 || busy"
            @click="turn(-1)"
          /><span>{{ page }} / {{ Math.max(1, Math.ceil(total / 20)) }}</span
          ><IconButton
            icon="next"
            :disabled="page * 20 >= total || busy"
            @click="turn(1)"
          />
        </div>
      </nav>
      <section v-if="selected">
        <ul>
          <li v-for="grant in selected.items" :key="grant.id">
            {{
              t(
                grant.subjectKind === 'user'
                  ? 'workspaceUpdates.people'
                  : grant.subjectKind === 'team'
                    ? 'workspaceUpdates.teams'
                    : 'problemScope.public',
              )
            }}
            ·
            {{
              grant.subjectKind === 'sitewide'
                ? t(
                    resource === 'contest'
                      ? 'contest.batch.sitewideRules'
                      : 'problemScope.public',
                  )
                : grant.subjectId
            }}
            <span v-if="grant.teamRoles?.length"
              >({{
                grant.teamRoles.map((role) => t(`role.${role}`)).join(', ')
              }})</span
            >
            ·
            {{
              t(
                grant.permission === 'batch_test'
                  ? 'contest.batch.permission'
                  : grant.permission === 'edit'
                    ? 'workspaceUpdates.edit'
                    : 'workspaceUpdates.view',
              )
            }}
            ·
            {{
              t(
                grant.effect === 'allow'
                  ? 'permissions.allow'
                  : 'permissions.deny',
              )
            }}
            <small v-if="grant.expiresAt">{{
              new Date(grant.expiresAt).toLocaleString()
            }}</small>
          </li>
        </ul>
      </section>
    </div>
  </dialog>
</template>
<style scoped>
.acl-history {
  position: fixed;
  inset: 0 0 0 auto;
  width: min(1100px, 96vw);
  height: 100dvh;
  max-height: 100dvh;
  max-width: 100vw;
  margin: 0;
  padding: 20px;
  border: 0;
  background: var(--surface);
  color: var(--text);
  box-shadow: -8px 0 30px #0004;
  overflow: hidden;
}
.acl-history[open] {
  display: flex;
  flex-direction: column;
  gap: 16px;
}
.acl-history::backdrop {
  background: #0009;
}
header {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 12px;
}
.history-columns {
  display: grid;
  grid-template-columns: minmax(200px, 27%) minmax(0, 1fr);
  grid-template-rows: minmax(0, 1fr);
  min-height: 0;
  gap: 20px;
  flex: 1;
}
.history-list {
  display: flex;
  min-width: 0;
  min-height: 0;
  flex-direction: column;
  gap: 4px;
  overflow: auto;
  overscroll-behavior: contain;
  scrollbar-gutter: stable;
}
.history-list > button {
  display: grid;
  flex-shrink: 0;
  overflow-wrap: anywhere;
  gap: 5px;
  width: 100%;
  padding: 10px;
  text-align: left;
  border: 0;
  background: transparent;
  color: inherit;
  transition:
    background-color 140ms,
    box-shadow 140ms;
}
.history-list > button.selected {
  background: var(--primary-soft);
  color: var(--primary);
}
.history-list > button:focus-visible {
  background: var(--primary-soft);
  box-shadow: inset 3px 0 var(--primary);
}
.history-list > button:not(.selected):hover:not(:focus-visible) {
  background: var(--primary-soft-hover);
}
.history-list small {
  opacity: 0.65;
}
.history-pages {
  position: sticky;
  bottom: 0;
  display: flex;
  align-items: center;
  justify-content: space-between;
  flex-shrink: 0;
  margin-top: auto;
  padding: 8px 0;
  background: var(--surface);
}
li {
  overflow-wrap: anywhere;
  margin-block: 8px;
}
@media (max-width: 700px) {
  .acl-history {
    width: 100vw;
    padding: 12px;
  }
  .history-columns {
    grid-template-columns: minmax(0, 1fr);
    grid-template-rows: minmax(0, 30%) minmax(0, 1fr);
  }
}
</style>
