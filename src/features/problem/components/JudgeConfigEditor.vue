<script setup lang="ts">
import { computed, onBeforeUnmount, onMounted, ref } from 'vue'
import { useI18n } from 'vue-i18n'
import ConfirmDialog from '../../../shared/components/ConfirmDialog.vue'
import {
  communicationInteractorName,
  switchCommunicationMode,
  type CommunicationMode,
  type JudgeAsset,
  type JudgeConfig,
  type JudgeWrap,
} from '../judge-config'
import JudgeAssetField from './JudgeAssetField.vue'
const model = defineModel<JudgeConfig>({ required: true })
const props = defineProps<{ type: string; slug?: string }>()
const emit = defineEmits<{ busy: [value: boolean] }>()
const { t } = useI18n()
const headerRemoveDialog = ref<InstanceType<typeof ConfirmDialog>>()
const pendingHeaderRemoval = ref<{
  name: string
  source: JudgeAsset
} | null>(null)

const mode = computed({
  get: () => model.value.communication?.mode ?? 'dual_source',
  set: (value: CommunicationMode) => {
    switchCommunicationMode(model.value, value)
    active.value = 'interactor'
  },
})
const judgeInInteractor = computed({
  get: () => Boolean(model.value.judgeInInteractor),
  set: (enabled: boolean) => {
    if (enabled) model.value.judgeInInteractor = true
    else {
      delete model.value.judgeInInteractor
      delete model.value.scoreMax
    }
  },
})
const scoreMaxDraft = computed({
  get: () => model.value.scoreMax ?? 1,
  set: (value: number) => {
    if (Number.isFinite(value) && value > 0 && value !== 1)
      model.value.scoreMax = value
    else delete model.value.scoreMax
  },
})
const fileIOEnabled = computed({
  get: () => Boolean(model.value.fileIO),
  set: (enabled: boolean) => {
    if (enabled) model.value.fileIO = { input: '', output: '' }
    else delete model.value.fileIO
  },
})

/* ── 双栏代码区：左栏目（交互库/前置/后置/SPJ + 头文件），右代码板块 ── */

type CodeSection = {
  id: string
  label: string
  /** 板块是否已启用（有资产对象）。 */
  enabled: () => boolean
  /** 启用（创建占位资产）。 */
  enable: () => void
  /** 清除（删除资产对象；不改变 checker kind 等其他选择）。 */
  clear: () => void
  /** 已启用时的资产对象（展示/编辑目标）。 */
  asset: () => JudgeAsset | undefined
  /** 编辑器整体替换资产（上传为文件引用等场景）。 */
  assign: (value: JudgeAsset) => void
  /** 编辑器显示名。 */
  fileName: () => string
}

const wrapSections = computed<CodeSection[]>(() => {
  const out: CodeSection[] = []
  const mkWrap = (
    id: string,
    label: string,
    enabled: () => boolean,
    enable: () => void,
    clear: () => void,
    asset: () => JudgeAsset | undefined,
    assign: (value: JudgeAsset) => void,
  ): CodeSection => ({
    id,
    label,
    enabled,
    enable,
    clear,
    asset,
    assign,
    // 编辑器/上传命名用规范文件名，栏目标题用语义名。
    fileName: () =>
      ({
        interactor:
          props.type === 'communication'
            ? communicationInteractorName(mode.value)
            : 'interactor.cpp',
        checker: 'checker.cpp',
        harness: 'harness.cpp',
        prepend: 'prepend.cpp',
        append: 'append.cpp',
      })[id] ?? `${id.replace('.', '-')}.cpp`,
  })
  if (props.type === 'interactive' || props.type === 'communication') {
    out.push(
      mkWrap(
        'interactor',
        t('judgeConfig.secInteractor'),
        () => Boolean(model.value.interactor),
        () => (model.value.interactor = { text: '' }),
        () => {
          delete model.value.interactor
          const communication = model.value.communication
          if (communication?.interactors)
            delete communication.interactors[communication.mode]
        },
        () => model.value.interactor,
        (value) => (model.value.interactor = value),
      ),
    )
  } else {
    out.push(
      mkWrap(
        'checker',
        'checker.cpp',
        () => model.value.checker?.kind === 'testlib',
        () => (model.value.checker = { kind: 'testlib', source: { text: '' } }),
        () => {
          delete model.value.checker
        },
        () =>
          model.value.checker?.kind === 'testlib'
            ? model.value.checker.source
            : undefined,
        (value) => (model.value.checker = { kind: 'testlib', source: value }),
      ),
    )
  }
  if (
    props.type === 'communication' &&
    model.value.communication?.mode === 'single_source'
  ) {
    out.push(
      mkWrap(
        'harness',
        t('judgeConfig.secHarness'),
        () => Boolean(model.value.communication?.harness),
        () => {
          const communication = (model.value.communication ??= {
            mode: 'single_source',
            harness: { text: '' },
          }) as { mode: string; harness?: JudgeAsset }
          communication.harness ??= { text: '' }
        },
        () => {
          const communication = model.value.communication as
            { mode: string; harness?: JudgeAsset } | undefined
          if (communication) delete communication.harness
        },
        () =>
          (
            model.value.communication as
              { mode: string; harness?: JudgeAsset } | undefined
          )?.harness,
        (value) => {
          const communication = (model.value.communication ??= {
            mode: 'single_source',
            harness: { text: '' },
          }) as { mode: string; harness?: JudgeAsset }
          communication.harness = value
        },
      ),
    )
  }
  if (props.type !== 'output_only') {
    out.push(
      mkWrap(
        'prepend',
        t('judgeConfig.secPrepend'),
        () => Boolean(model.value.wrap?.prepend),
        () => ((model.value.wrap ??= {}).prepend = { text: '' }),
        () => {
          if (model.value.wrap) {
            delete model.value.wrap.prepend
            if (!model.value.wrap.prepend && !model.value.wrap.append)
              delete model.value.wrap
          }
        },
        () => model.value.wrap?.prepend,
        (value) => ((model.value.wrap ??= {}).prepend = value),
      ),
      mkWrap(
        'append',
        t('judgeConfig.secAppend'),
        () => Boolean(model.value.wrap?.append),
        () => ((model.value.wrap ??= {}).append = { text: '' }),
        () => {
          if (model.value.wrap) {
            delete model.value.wrap.append
            if (!model.value.wrap.prepend && !model.value.wrap.append)
              delete model.value.wrap
          }
        },
        () => model.value.wrap?.append,
        (value) => ((model.value.wrap ??= {}).append = value),
      ),
    )
    // 双源通信：每份代码独立的前置/后置。
    if (
      props.type === 'communication' &&
      model.value.communication?.mode === 'dual_source'
    ) {
      for (const role of ['main', 'partner'] as const) {
        const roleLabel =
          role === 'main'
            ? t('judgeConfig.mainProgram')
            : t('judgeConfig.partnerProgram')
        for (const field of ['prepend', 'append'] as const) {
          const fieldLabel =
            field === 'prepend'
              ? t('judgeConfig.secPrepend')
              : t('judgeConfig.secAppend')
          out.push(
            mkWrap(
              `${role}.${field}`,
              `${fieldLabel} · ${roleLabel}`,
              () => Boolean(model.value.communication?.[role]?.[field]),
              () =>
                (((
                  model.value.communication as {
                    main?: JudgeWrap
                    partner?: JudgeWrap
                  }
                )[role] ??= {})[field] = { text: '' }),
              () => {
                const communication = model.value.communication as
                  { main?: JudgeWrap; partner?: JudgeWrap } | undefined
                const wrap = communication?.[role]
                if (!wrap) return
                delete wrap[field]
                if (!wrap.prepend && !wrap.append && communication)
                  delete communication[role]
              },
              () => model.value.communication?.[role]?.[field],
              (value) =>
                (((
                  model.value.communication as {
                    main?: JudgeWrap
                    partner?: JudgeWrap
                  }
                )[role] ??= {})[field] = value),
            ),
          )
        }
      }
    }
  }
  return out
})

const headersAllowed = computed(() => props.type !== 'output_only')
const active = ref('')

const firstSection = computed(
  () => wrapSections.value[0]?.id ?? (headersAllowed.value ? 'header:0' : ''),
)
if (!active.value) active.value = firstSection.value

const activeSection = computed(() =>
  wrapSections.value.find((item) => item.id === active.value),
)
const activeHeaderIndex = computed(() =>
  active.value.startsWith('header:')
    ? Number(active.value.slice('header:'.length))
    : -1,
)
const activeHeader = computed(() => {
  if (activeHeaderIndex.value < 0) return undefined
  return model.value.headers?.[activeHeaderIndex.value]
})

function selectSection(id: string) {
  active.value = id
}

function enableActive() {
  activeSection.value?.enable()
}
function clearActive() {
  activeSection.value?.clear()
}
function requestRemoveHeader(
  target?: HTMLElement | Event | { x: number; y: number },
) {
  const index = activeHeaderIndex.value
  const header = model.value.headers?.[index]
  if (index < 0 || !header) return
  pendingHeaderRemoval.value = header
  headerRemoveDialog.value?.show(target)
}
function confirmRemoveHeader() {
  const header = pendingHeaderRemoval.value
  pendingHeaderRemoval.value = null
  if (!header) return
  const index = model.value.headers?.indexOf(header) ?? -1
  if (index < 0) return
  model.value.headers?.splice(index, 1)
  active.value = firstSection.value
}

/* 左栏右键：添加头文件（在选中项上再提供删除）。 */
const menu = ref<{ x: number; y: number; onHeader: boolean } | null>(null)
function openMenu(event: MouseEvent, onHeader: boolean) {
  menu.value = { x: event.clientX, y: event.clientY, onHeader }
}
function addHeader() {
  menu.value = null
  ;(model.value.headers ??= []).push({ name: '', source: { text: '' } })
  active.value = `header:${model.value.headers.length - 1}`
}
function menuRemoveHeader() {
  const anchor = menu.value && { x: menu.value.x, y: menu.value.y }
  menu.value = null
  requestRemoveHeader(anchor ?? undefined)
}
function onWindowMouseDown(event: MouseEvent) {
  if (!(event.target instanceof Element)) return
  if (menu.value && !event.target.closest('.code-nav-menu')) menu.value = null
}
onMounted(() => window.addEventListener('mousedown', onWindowMouseDown))
onBeforeUnmount(() =>
  window.removeEventListener('mousedown', onWindowMouseDown),
)
</script>
<template>
  <section class="judge-config">
    <p
      v-if="type === 'traditional' || type === 'output_only'"
      class="comparison-status"
    >
      {{ $t('judgeConfig.checker') }}：{{
        model.checker?.source?.fileId || model.checker?.source?.text?.trim()
          ? $t('judgeConfig.special')
          : $t('judgeConfig.default')
      }}
      <span class="muted">{{ $t('judgeConfig.comparisonHint') }}</span>
    </p>
    <template v-if="type === 'communication'">
      <label
        >{{ $t('judgeConfig.communication')
        }}<select v-model="mode">
          <option value="dual_source">{{ $t('judgeConfig.dual') }}</option>
          <option value="shared_source">
            {{ $t('workspaceUpdates.sharedSource') }}
          </option>
          <option value="single_source">{{ $t('judgeConfig.single') }}</option>
        </select></label
      >
    </template>
    <p v-if="type === 'communication'" class="muted">
      {{
        $t(
          mode === 'single_source'
            ? 'judgeConfig.singleRunHint'
            : mode === 'shared_source'
              ? 'workspaceUpdates.sharedSourceHint'
              : 'judgeConfig.sequentialHint',
        )
      }}
    </p>
    <!-- 交互/通信：interactor 判题模式 -->
    <template v-if="type === 'interactive' || type === 'communication'">
      <label class="checkbox-label"
        ><input v-model="judgeInInteractor" type="checkbox" />{{
          $t('judgeConfig.judgeInInteractor')
        }}</label
      >
      <label v-if="model.judgeInInteractor"
        >{{ $t('judgeConfig.scoreMax')
        }}<input
          v-model.number="scoreMaxDraft"
          type="number"
          min="0"
          step="any"
          placeholder="1"
      /></label>
      <p v-if="model.judgeInInteractor" class="muted">
        {{ $t('judgeConfig.judgeInInteractorHint') }}
      </p>
    </template>
    <!-- 传统题：文件 IO 重定向 -->
    <template v-if="type === 'traditional'">
      <label class="checkbox-label"
        ><input v-model="fileIOEnabled" type="checkbox" />{{
          $t('judgeConfig.fileIO')
        }}</label
      >
      <div v-if="model.fileIO" class="fileio-fields">
        <label
          >{{ $t('judgeConfig.fileIOInput')
          }}<input
            v-model="model.fileIO.input"
            placeholder="xxx.in"
            maxlength="128"
        /></label>
        <label
          >{{ $t('judgeConfig.fileIOOutput')
          }}<input
            v-model="model.fileIO.output"
            placeholder="xxx.out"
            maxlength="128"
        /></label>
        <p class="muted">
          {{ $t('judgeConfig.fileIOHint') }}
        </p>
      </div>
    </template>

    <!-- 双栏代码区：左栏目 / 右代码板块 -->
    <div v-if="wrapSections.length || headersAllowed" class="code-panes">
      <nav
        class="code-nav"
        @contextmenu.prevent="openMenu($event, activeHeaderIndex >= 0)"
      >
        <button
          v-for="section in wrapSections"
          :key="section.id"
          type="button"
          :class="{ active: active === section.id, armed: section.enabled() }"
          @click="selectSection(section.id)"
        >
          <span class="dot" />{{ section.label }}
        </button>
        <button
          v-for="(header, index) in headersAllowed ? (model.headers ?? []) : []"
          :key="`header:${index}`"
          type="button"
          :class="{ active: active === `header:${index}`, armed: true }"
          @contextmenu.prevent.stop="openMenu($event, true)"
          @click="selectSection(`header:${index}`)"
        >
          <span class="dot header" />{{ header.name || 'header.h' }}
        </button>
        <p class="muted nav-hint">
          {{ $t('judgeConfig.navHint') }}
        </p>
      </nav>
      <div class="code-pane">
        <template v-if="activeSection">
          <div class="pane-head">
            <h3>{{ activeSection.label }}</h3>
            <span class="pane-actions">
              <template v-if="!activeSection.enabled()">
                <button type="button" class="secondary" @click="enableActive">
                  {{ $t('judgeConfig.enableAsset') }}
                </button>
              </template>
              <template v-else>
                <button type="button" class="secondary" @click="clearActive">
                  {{ $t('judgeConfig.clearAsset') }}
                </button>
              </template>
            </span>
          </div>
          <p v-if="!activeSection.enabled()" class="muted">
            {{ $t('judgeConfig.emptySection') }}
          </p>
          <JudgeAssetField
            v-else
            :key="`${type}-${mode}-${activeSection.id}`"
            :model-value="activeSection.asset()!"
            :label="activeSection.fileName()"
            :slug="slug"
            @update:model-value="(value) => activeSection!.assign(value)"
            @busy="emit('busy', $event)"
          />
        </template>
        <template v-else-if="activeHeader">
          <div class="pane-head">
            <h3>{{ activeHeader.name || 'header.h' }}</h3>
            <span class="pane-actions">
              <button
                type="button"
                class="secondary"
                @click="requestRemoveHeader($event)"
              >
                {{ $t('judgeConfig.removeHeader') }}
              </button>
            </span>
          </div>
          <label
            >{{ $t('judgeConfig.headerName')
            }}<input
              v-model="activeHeader.name"
              maxlength="128"
              placeholder="lib.h"
          /></label>
          <JudgeAssetField
            :key="`header-${activeHeaderIndex}`"
            v-model="activeHeader.source"
            :label="activeHeader.name || 'header.h'"
            :slug="slug"
            @busy="emit('busy', $event)"
          />
        </template>
        <p v-else class="muted">
          {{ $t('judgeConfig.pickSection') }}
        </p>
      </div>
    </div>

    <!-- 左栏右键菜单：添加/删除头文件 -->
    <Teleport to="body">
      <div
        v-if="menu"
        class="code-nav-menu"
        :style="{ left: `${menu.x}px`, top: `${menu.y}px` }"
        @click.stop
        @contextmenu.prevent.stop
      >
        <button type="button" :disabled="!headersAllowed" @click="addHeader">
          {{ $t('judgeConfig.addHeader') }}
        </button>
        <button
          v-if="menu.onHeader"
          type="button"
          class="danger-item"
          @click="menuRemoveHeader"
        >
          {{ $t('judgeConfig.removeHeader') }}
        </button>
      </div>
    </Teleport>
    <ConfirmDialog
      ref="headerRemoveDialog"
      :title="t('judgeConfig.removeHeader')"
      :message="t('common.confirm')"
      danger
      @confirm="confirmRemoveHeader"
    />
  </section>
</template>
<style scoped>
.judge-config {
  display: flex;
  flex-direction: column;
  gap: 10px;
  min-width: 0;
}
.judge-config > label {
  gap: 4px;
}
.judge-config > .muted {
  margin: 0;
  font-size: 0.8125rem;
  line-height: 1.5;
}
.judge-config input:not([type='checkbox']),
.judge-config select {
  height: 32px;
  padding: 6px 8px;
  border-radius: 4px;
  font-size: 0.875rem;
  line-height: 18px;
}
.fileio-fields {
  display: flex;
  flex-wrap: wrap;
  gap: 8px;
  align-items: center;
  border: 1px solid var(--border);
  border-radius: 8px;
  padding: 8px 10px;
}
.fileio-fields label {
  flex: 1 1 180px;
  display: flex;
  flex-direction: column;
  gap: 4px;
}
.fileio-fields .muted {
  flex-basis: 100%;
  margin: 0;
}

/* 双栏代码区 */
.code-panes {
  display: grid;
  grid-template-columns: 180px minmax(0, 1fr);
  gap: 0;
  border: 1px solid var(--border);
  border-radius: 8px;
  min-height: 320px;
}
.code-nav {
  display: flex;
  flex-direction: column;
  gap: 2px;
  padding: 8px;
  border-right: 1px solid var(--border);
  overflow-y: auto;
}
.code-nav button {
  display: flex;
  align-items: center;
  gap: 8px;
  padding: 6px 10px;
  border: none;
  border-radius: 6px;
  background: transparent;
  text-align: left;
  cursor: pointer;
  color: inherit;
  font-size: 13px;
}
.code-nav button:hover {
  background: color-mix(in srgb, currentColor 7%, transparent);
}
.code-nav button.active {
  background: color-mix(in srgb, #4c6ef5 16%, transparent);
  font-weight: 600;
}
.code-nav .dot {
  flex: none;
  width: 8px;
  height: 8px;
  border-radius: 50%;
  border: 1px solid var(--border);
  background: transparent;
}
.code-nav .dot.header {
  border-radius: 2px;
}
.code-nav button.armed .dot {
  background: #2f9e44;
  border-color: #2f9e44;
}
.code-nav .nav-hint {
  margin: 6px 2px 0;
  font-size: 12px;
}
.code-pane {
  padding: 10px;
  display: flex;
  flex-direction: column;
  gap: 8px;
  min-width: 0;
}
.pane-head {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 8px;
}
.pane-head h3 {
  margin: 0;
}
.pane-actions {
  display: flex;
  gap: 8px;
}

/* 右键菜单 */
.code-nav-menu {
  position: fixed;
  z-index: 200;
  display: flex;
  flex-direction: column;
  min-width: 160px;
  padding: 4px;
  background: var(--surface, #fff);
  border: 1px solid var(--border);
  border-radius: 8px;
  box-shadow: 0 10px 28px rgb(0 0 0 / 22%);
}
.code-nav-menu button {
  padding: 6px 10px;
  font-size: 12.5px;
  text-align: left;
  background: transparent;
  border: none;
  border-radius: 5px;
  cursor: pointer;
}
.code-nav-menu button:hover:not(:disabled) {
  background: color-mix(in srgb, currentColor 8%, transparent);
}
.code-nav-menu .danger-item {
  color: #dc2626;
}
.code-nav-menu .danger-item:hover:not(:disabled) {
  background: color-mix(in srgb, #dc2626 12%, transparent);
}

@media (max-width: 800px) {
  .code-panes {
    grid-template-columns: 1fr;
  }
  .code-nav {
    flex-direction: row;
    flex-wrap: wrap;
    border-right: none;
    border-bottom: 1px solid var(--border);
  }
}
</style>
