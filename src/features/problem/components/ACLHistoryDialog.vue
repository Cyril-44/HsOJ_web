<script setup lang="ts">
import { nextTick, ref, watch } from 'vue'
import { useI18n } from 'vue-i18n'
import { problemApi } from '../api'
import type { ProblemACLRevision, ProblemGrant } from '../types'
type ACLRevision = Omit<ProblemACLRevision, 'items'> & {
  items?: Omit<ProblemGrant, 'problemId'>[]
}
import IconButton from '../../../shared/components/IconButton.vue'
import { getApiErrorMessage } from '../../../shared/api/http'
const props = defineProps<{
  open: boolean
  slug: string
  history?: (
    id: string,
    page: number,
  ) => Promise<{ items: ACLRevision[]; total: number }>
  detail?: (id: string, revision: string) => Promise<ACLRevision>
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
    const result = await (props.detail ?? problemApi.aclHistoryDetail)(
      props.slug,
      id,
    )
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
    const result = await (props.history ?? problemApi.aclHistory)(
      props.slug,
      page.value,
    )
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
    <p
      v-if="error"
      role="alert"
    >
      {{ error }}
      <button
        type="button"
        :disabled="busy"
        @click="load"
      >
        {{ t('common.retry') }}
      </button>
    </p>
    <div class="history-columns">
      <nav>
        <button
          v-for="entry in entries"
          :key="entry.id"
          type="button"
          :class="{ selected: selected?.id === entry.id }"
          @click="inspect(entry.id)"
        >
          <strong>#{{ entry.revision }} · {{ entry.reason }}</strong><small>{{ new Date(entry.createdAt).toLocaleString() }}</small>
        </button>
      </nav>
      <section v-if="selected">
        <ul>
          <li
            v-for="grant in selected.items"
            :key="grant.id"
          >
            {{
              t(
                grant.subjectKind === 'user'
                  ? 'workspaceUpdates.people'
                  : 'problemScope.domain',
              )
            }}
            ·
            {{
              grant.subjectId === '00000000-0000-0000-0000-000000000000'
                ? t('problemScope.public')
                : grant.subjectId
            }}
            <span v-if="grant.domainRoles?.length">({{
              grant.domainRoles.map((role) => t(`role.${role}`)).join(', ')
            }})</span>
            ·
            {{
              t(
                grant.permission === 'edit'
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
    <footer>
      <IconButton
        icon="previous"
        :disabled="page <= 1 || busy"
        @click="turn(-1)"
      /><span>{{ page }} / {{ Math.max(1, Math.ceil(total / 20)) }}</span><IconButton
        icon="next"
        :disabled="page * 20 >= total || busy"
        @click="turn(1)"
      />
    </footer>
  </dialog>
</template>
<style scoped>
.acl-history {
  width: min(1000px, 95vw);
  max-height: 90dvh;
  overflow: auto;
  border: 1px solid var(--border);
  border-radius: 10px;
  background: var(--surface);
  color: var(--text);
  padding: 20px;
  box-shadow: 0 20px 80px #0007;
}
.acl-history::backdrop {
  background: #0009;
}
header,
footer {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 12px;
}
.history-columns {
  display: grid;
  grid-template-columns: minmax(160px, 30%) minmax(0, 1fr);
  gap: 20px;
}
nav > button {
  display: grid;
  gap: 5px;
  width: 100%;
  padding: 10px;
  text-align: left;
  border: 0;
  background: transparent;
}
nav > button.selected {
  background: var(--primary-soft);
  color: var(--primary);
}
nav > button {
  transition:
    background-color 140ms,
    box-shadow 140ms;
}
nav > button:focus-visible {
  background: var(--primary-soft);
  box-shadow: inset 3px 0 var(--primary);
}
nav > button:not(.selected):hover:not(:focus-visible) {
  background: var(--primary-soft-hover);
}
li {
  overflow-wrap: anywhere;
  margin-block: 8px;
}
@media (max-width: 700px) {
  .history-columns {
    grid-template-columns: 1fr;
  }
}
</style>
