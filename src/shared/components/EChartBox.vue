<script setup lang="ts">
import { onBeforeUnmount, onMounted, ref, watch } from 'vue'
import * as echarts from 'echarts/core'
import { BarChart, LineChart, PieChart } from 'echarts/charts'
import {
  GridComponent,
  LegendComponent,
  TitleComponent,
  TooltipComponent,
} from 'echarts/components'
import { CanvasRenderer } from 'echarts/renderers'

echarts.use([
  BarChart,
  LineChart,
  PieChart,
  GridComponent,
  LegendComponent,
  TitleComponent,
  TooltipComponent,
  CanvasRenderer,
])

const DARK_THEME_NAME = 'hsoj-stats-dark'
let darkThemeRegistered = false

function ensureDarkThemeRegistered() {
  if (darkThemeRegistered) return
  echarts.registerTheme(DARK_THEME_NAME, {
    backgroundColor: 'transparent',
    textStyle: { color: '#d4d4d8' },
    title: { textStyle: { color: '#f4f4f5' } },
    legend: { textStyle: { color: '#d4d4d8' } },
    tooltip: {
      backgroundColor: '#1f2329',
      borderColor: '#3f3f46',
      textStyle: { color: '#f4f4f5' },
    },
    categoryAxis: {
      axisLabel: { color: '#a1a1aa' },
      axisLine: { lineStyle: { color: '#52525b' } },
      splitLine: { lineStyle: { color: '#27272a' } },
    },
    valueAxis: {
      axisLabel: { color: '#a1a1aa' },
      axisLine: { lineStyle: { color: '#52525b' } },
      splitLine: { lineStyle: { color: '#27272a' } },
    },
  })
  darkThemeRegistered = true
}

function isDarkModeActive(): boolean {
  if (typeof document === 'undefined') return false
  const explicit = document.documentElement.dataset.theme
  if (explicit === 'dark') return true
  if (explicit === 'light') return false
  return Boolean(window.matchMedia?.('(prefers-color-scheme: dark)').matches)
}

const props = withDefaults(
  defineProps<{
    option: Record<string, unknown>
    height?: string
    ariaLabel?: string
  }>(),
  {
    height: '300px',
    ariaLabel: '',
  },
)

const containerRef = ref<HTMLElement | null>(null)
let chart: echarts.ECharts | null = null
let resizeObserver: ResizeObserver | null = null
let themeObserver: MutationObserver | null = null
let mediaQuery: MediaQueryList | null = null
let lastDarkMode = false

function initChart() {
  const el = containerRef.value
  if (!el) return
  ensureDarkThemeRegistered()
  lastDarkMode = isDarkModeActive()
  chart?.dispose()
  chart = echarts.init(el, lastDarkMode ? DARK_THEME_NAME : undefined)
  chart.setOption(props.option, { notMerge: true })
}

function syncTheme() {
  const nextDark = isDarkModeActive()
  if (nextDark !== lastDarkMode || !chart) {
    initChart()
  }
}

onMounted(() => {
  initChart()
  const el = containerRef.value
  if (el && typeof ResizeObserver !== 'undefined') {
    resizeObserver = new ResizeObserver(() => {
      chart?.resize()
    })
    resizeObserver.observe(el)
  }
  if (typeof MutationObserver !== 'undefined') {
    themeObserver = new MutationObserver(() => syncTheme())
    themeObserver.observe(document.documentElement, {
      attributes: true,
      attributeFilter: ['data-theme'],
    })
  }
  if (typeof window.matchMedia === 'function') {
    mediaQuery = window.matchMedia('(prefers-color-scheme: dark)')
    mediaQuery.addEventListener?.('change', syncTheme)
  }
})

watch(
  () => props.option,
  (nextOption) => {
    if (!chart) {
      initChart()
      return
    }
    chart.setOption(nextOption, { notMerge: true })
  },
  { deep: true },
)

onBeforeUnmount(() => {
  resizeObserver?.disconnect()
  resizeObserver = null
  themeObserver?.disconnect()
  themeObserver = null
  mediaQuery?.removeEventListener?.('change', syncTheme)
  mediaQuery = null
  chart?.dispose()
  chart = null
})
</script>

<template>
  <div
    ref="containerRef"
    class="echart-box"
    :style="{ height }"
    role="img"
    :aria-label="ariaLabel || undefined"
  />
</template>

<style scoped>
.echart-box {
  width: 100%;
  min-width: 0;
}
</style>
