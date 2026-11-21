<script setup lang="ts">
import { onBeforeUnmount, ref, watch } from 'vue'
import { contestApi } from '../api'
import type { ContestConfigRevision, ContestRules } from '../types'
import { getApiErrorMessage } from '../../../shared/api/http'
import ReasonAction from '../../../shared/components/ReasonAction.vue'

const props = defineProps<{ contest: ContestRules }>()
const emit = defineEmits<{ restored: [revision: ContestConfigRevision] }>()
const items = ref<Array<Omit<ContestConfigRevision, 'config'>>>([])
const selected = ref<ContestConfigRevision>()
const page = ref(1)
const total = ref(0)
const busy = ref(false)
const error = ref('')
const latestRevision = ref(props.contest.configVersion ?? 0)
let generation = 0

async function load(target = 1) {
  const run = ++generation
  busy.value = true
  error.value = ''
  try {
    const result = await contestApi.configHistory(props.contest.id, target)
    if (run !== generation) return
    items.value = result.items
    page.value = result.page
    total.value = result.total
    selected.value = undefined
  } catch (cause) {
    if (run === generation) error.value = getApiErrorMessage(cause)
  } finally {
    if (run === generation) busy.value = false
  }
}

async function show(item: Omit<ContestConfigRevision, 'config'>) {
  const run = ++generation
  busy.value = true
  error.value = ''
  try {
    const result = await contestApi.configHistoryDetail(
      props.contest.id,
      item.id,
    )
    if (run === generation) selected.value = result
  } catch (cause) {
    if (run === generation) error.value = getApiErrorMessage(cause)
  } finally {
    if (run === generation) busy.value = false
  }
}

async function restore(reason: string) {
  if (!selected.value || busy.value) return
  busy.value = true
  error.value = ''
  try {
    const result = await contestApi.restoreConfig(
      props.contest.id,
      selected.value.id,
      {
        expectedRevision: latestRevision.value,
        reason,
      },
    )
    latestRevision.value = result.revision
    emit('restored', result)
    await load(1)
  } catch (cause) {
    error.value = getApiErrorMessage(cause)
  } finally {
    busy.value = false
  }
}

watch(
  () => [props.contest.id, props.contest.configVersion] as const,
  () => {
    latestRevision.value = props.contest.configVersion ?? latestRevision.value
    void load(1)
  },
  { immediate: true },
)
onBeforeUnmount(() => {
  generation++
})
</script>

<template>
  <section class="contest-history" aria-label="Contest configuration history">
    <p v-if="error" class="error-message" role="alert">{{ error }}</p>
    <div class="history-columns">
      <nav class="history-list" :aria-busy="busy">
        <p v-if="!items.length && !busy" class="muted">
          {{ $t('common.empty') }}
        </p>
        <button
          v-for="item in items"
          :key="item.id"
          type="button"
          :class="{ selected: selected?.id === item.id }"
          :disabled="busy"
          @click="show(item)"
        >
          <strong>#{{ item.revision }}</strong>
          <small>{{ new Date(item.createdAt).toLocaleString() }}</small>
          <small>{{ item.reason }}</small>
        </button>
        <div v-if="total > 20" class="history-pages">
          <button
            type="button"
            :disabled="busy || page <= 1"
            @click="load(page - 1)"
          >
            ‹
          </button>
          <span>{{ page }} / {{ Math.ceil(total / 20) }}</span>
          <button
            type="button"
            :disabled="busy || page * 20 >= total"
            @click="load(page + 1)"
          >
            ›
          </button>
        </div>
      </nav>
      <article v-if="selected" class="history-detail">
        <header>
          <h3>{{ selected.config.name }}</h3>
          <span>#{{ selected.revision }}</span>
        </header>
        <p>
          {{ selected.reason }} ·
          {{ new Date(selected.createdAt).toLocaleString() }}
        </p>
        <dl>
          <dt>{{ $t('contest.formatLabel') }}</dt>
          <dd>{{ $t(`contest.format.${selected.config.format}`) }}</dd>
          <dt>{{ $t('contest.startsAt') }}</dt>
          <dd>{{ new Date(selected.config.startsAt).toLocaleString() }}</dd>
          <dt>{{ $t('contest.endsAt') }}</dt>
          <dd>{{ new Date(selected.config.endsAt).toLocaleString() }}</dd>
          <dt>{{ $t('contest.scoreBasisLabel') }}</dt>
          <dd>{{ selected.config.scoreBasis }}</dd>
          <dt>{{ $t('contest.problems') }}</dt>
          <dd>
            {{
              selected.config.problems
                .map((problem) => `${problem.label}: ${problem.problemSlug}`)
                .join(', ')
            }}
          </dd>
        </dl>
        <ReasonAction
          :action-label="$t('contest.history.restore')"
          :auto-reason="
            $t('contest.history.restoreReason', { revision: selected.revision })
          "
          button-class="secondary"
          :disabled="busy || selected.revision === latestRevision"
          @run="restore"
        />
      </article>
      <p v-else class="muted history-detail">
        {{ $t('contest.history.select') }}
      </p>
    </div>
  </section>
</template>

<style scoped>
.history-columns {
  display: grid;
  grid-template-columns: minmax(190px, 30%) minmax(0, 1fr);
  gap: 20px;
  min-height: 260px;
}
.history-list {
  display: flex;
  flex-direction: column;
  gap: 6px;
  max-height: 55vh;
  overflow: auto;
}
.history-list > button {
  display: grid;
  gap: 4px;
  text-align: left;
  padding: 10px;
  border: 1px solid var(--border);
  border-radius: 6px;
  background: var(--surface);
  color: var(--text);
}
.history-list > button.selected {
  border-color: var(--primary);
  background: var(--primary-soft);
}
.history-list small {
  overflow-wrap: anywhere;
}
.history-pages {
  display: flex;
  align-items: center;
  justify-content: space-between;
}
.history-detail {
  min-width: 0;
  overflow-wrap: anywhere;
}
.history-detail header {
  display: flex;
  justify-content: space-between;
  gap: 12px;
}
.history-detail dl {
  display: grid;
  grid-template-columns: max-content minmax(0, 1fr);
  gap: 8px 16px;
}
.history-detail dt {
  color: var(--muted);
}
.history-detail dd {
  margin: 0;
}
@media (max-width: 650px) {
  .history-columns {
    grid-template-columns: 1fr;
  }
  .history-list {
    max-height: 32vh;
  }
}
</style>
