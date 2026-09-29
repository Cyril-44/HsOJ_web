<script setup lang="ts">
import { computed, onMounted, ref, watch } from 'vue'
import { useAuthStore } from '../features/auth/stores/auth'
import { http, unwrapResponse } from '../shared/api/http'
import { useUserNames } from '../shared/user-names/useUserNames'
import AdminTabs from '../features/admin/components/AdminTabs.vue'
import PaginationBar from '../shared/components/PaginationBar.vue'
import { useServerPagination } from '../shared/composables/useServerPagination'

/**
 * 管理后台 · 站点审计日志（/admin/logs）：
 * 日志类型多选（复选框，可任意组合）→ 服务端过滤 + 分页，最新在前。
 */
type AuditEvent = {
  id: string
  source: string
  action: string
  actorId: string
  targetType?: string
  targetId?: string
  summary: string
  reason?: string
  detail?: Record<string, unknown>
  occurredAt: string
}

const auditLogApi = {
  list: (query: { sources?: string; page?: number; pageSize?: number }) =>
    unwrapResponse<{
      items: AuditEvent[]
      total: number
      page: number
      pageSize: number
      availableSources: string[]
    }>(http.get('/admin/logs', { params: query })),
}

const auth = useAuthStore()

/** 服务端下发的可用日志类型；复选框勾选的才纳入查询。 */
const availableSources = ref<string[]>([])
const enabledSources = ref<Set<string>>(new Set())

const sourceLabelKey = (source: string) => `adminLogs.source.${source}`

const {
  page,
  total,
  items: events,
  isLoading,
  hasError,
  pageCount,
  load,
  go,
} = useServerPagination<AuditEvent>({
  kind: 'users',
  fetchPage: (target, size) =>
    auditLogApi
      .list({
        sources:
          enabledSources.value.size > 0
            ? [...enabledSources.value].join(',')
            : undefined,
        page: target,
        pageSize: size,
      })
      .then((result) => {
        if (result.availableSources?.length)
          availableSources.value = result.availableSources
        return result
      }),
})

function toggleSource(source: string, checked: boolean) {
  const next = new Set(enabledSources.value)
  if (checked) next.add(source)
  else next.delete(source)
  enabledSources.value = next
}

watch(enabledSources, () => void load(1))

/** 提交人/操作者：UUID → 显示名。 */
const { resolve: resolveUserName } = useUserNames()

function formatTime(iso: string): string {
  return new Date(iso).toLocaleString()
}

const isPlatformAdmin = computed(() => auth.user?.role === 'admin')

onMounted(() => void load(1))
</script>

<template>
  <section class="page admin-logs">
    <div class="page-heading">
      <div>
        <p class="eyebrow">
          {{ $t('nav.admin') }}
        </p>
        <h1>{{ $t('adminLogs.title') }}</h1>
      </div>
      <button
        class="secondary"
        type="button"
        @click="load(page)"
      >
        {{ $t('common.retry') }}
      </button>
    </div>

    <AdminTabs />

    <div
      v-if="!isPlatformAdmin"
      class="card status-card"
    >
      {{ $t('adminLogs.adminOnly') }}
    </div>
    <template v-else>
      <!-- 日志类型：多选复选框（全不选 = 全部类型） -->
      <div class="card admin-logs-sources">
        <span class="admin-logs-sources-label">{{ $t('adminLogs.sources') }}</span>
        <label
          v-for="source in availableSources"
          :key="source"
          class="checkbox-label admin-log-source"
        >
          <input
            type="checkbox"
            :checked="enabledSources.has(source)"
            @change="
              toggleSource(source, ($event.target as HTMLInputElement).checked)
            "
          >
          {{ $t(sourceLabelKey(source)) }}
        </label>
        <span class="muted admin-logs-sources-hint">
          {{ $t('adminLogs.sourcesHint') }}
        </span>
      </div>

      <div
        v-if="isLoading"
        class="card status-card"
      >
        {{ $t('common.loading') }}
      </div>
      <div
        v-else-if="hasError"
        class="card status-card"
      >
        <p role="alert">
          {{ $t('errors.requestFailed') }}
        </p>
        <button
          class="primary"
          type="button"
          @click="load(page)"
        >
          {{ $t('common.retry') }}
        </button>
      </div>
      <div
        v-else-if="events.length === 0"
        class="card status-card"
      >
        {{ $t('common.empty') }}
      </div>
      <div
        v-else
        class="card data-table"
      >
        <div class="data-row data-head admin-log-grid">
          <span>{{ $t('adminLogs.col.time') }}</span>
          <span>{{ $t('adminLogs.col.source') }}</span>
          <span>{{ $t('adminLogs.col.actor') }}</span>
          <span>{{ $t('adminLogs.col.summary') }}</span>
          <span>{{ $t('problemEditor.reason') }}</span>
        </div>
        <div
          v-for="event in events"
          :key="event.id"
          class="data-row admin-log-grid"
        >
          <span class="mono">{{ formatTime(event.occurredAt) }}</span>
          <span>
            <span :class="`admin-log-tag admin-log-tag--${event.source}`">
              {{ $t(sourceLabelKey(event.source)) }}
            </span>
          </span>
          <span>{{ resolveUserName(event.actorId) ?? event.actorId.slice(0, 8) }}</span>
          <span class="admin-log-summary">
            {{ event.summary }}
            <span
              v-if="event.targetId"
              class="muted mono"
            >{{ event.targetId.slice(0, 12) }}</span>
          </span>
          <span class="table-note">
            {{ event.reason || '—' }}
          </span>
        </div>
        <PaginationBar
          :page="page"
          :pages="pageCount"
          :total="total"
          @update:page="go"
        />
      </div>
    </template>
  </section>
</template>

<style scoped>
.admin-logs-sources {
  display: flex;
  align-items: center;
  flex-wrap: wrap;
  gap: 6px 16px;
  margin-bottom: 16px;
}
.admin-logs-sources-label {
  font-weight: 600;
  font-size: 14px;
}
.admin-log-source {
  min-height: auto;
}
.admin-logs-sources-hint {
  font-size: 12px;
  margin-left: auto;
}
.admin-log-grid {
  grid-template-columns: 170px 110px 140px 1fr 180px;
}
.admin-log-tag {
  display: inline-block;
  padding: 2px 10px;
  border-radius: 999px;
  font-size: 12px;
  background: color-mix(in srgb, currentColor 8%, transparent);
}
.admin-log-tag--user {
  color: #4c6ef5;
  background: color-mix(in srgb, #4c6ef5 10%, transparent);
}
.admin-log-tag--permissions {
  color: #b8860b;
  background: color-mix(in srgb, #b8860b 12%, transparent);
}
.admin-log-tag--admin {
  color: #e5484d;
  background: color-mix(in srgb, #e5484d 10%, transparent);
}
.admin-log-tag--problem {
  color: #2f9e6e;
  background: color-mix(in srgb, #2f9e6e 12%, transparent);
}
.admin-log-summary {
  min-width: 0;
}
</style>
