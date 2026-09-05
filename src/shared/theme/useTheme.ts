import { computed, onMounted, ref } from 'vue'
import { darkTheme, lightTheme, type GlobalTheme } from 'naive-ui'

export type ThemePreference = 'system' | 'light' | 'dark'

const preference = ref<ThemePreference>(
  (localStorage.getItem('oj.theme') as ThemePreference | null) ?? 'system',
)
const systemDark = ref(false)
let mediaQuery: MediaQueryList | null = null
let initialized = false

function applyTheme() {
  const dark = preference.value === 'dark' || (preference.value === 'system' && systemDark.value)
  document.documentElement.dataset.theme = dark ? 'dark' : 'light'
  document.documentElement.style.colorScheme = dark ? 'dark' : 'light'
}

function onSystemThemeChange(event: MediaQueryListEvent) {
  systemDark.value = event.matches
  if (preference.value === 'system') applyTheme()
}

export function useTheme() {
  const isDark = computed(
    () => preference.value === 'dark' || (preference.value === 'system' && systemDark.value),
  )
  const naiveTheme = computed<GlobalTheme>(() => (isDark.value ? darkTheme : lightTheme))

  function setPreference(next: ThemePreference) {
    preference.value = next
    localStorage.setItem('oj.theme', next)
    applyTheme()
  }

  function cycleTheme() {
    const next: ThemePreference =
      preference.value === 'system'
        ? 'light'
        : preference.value === 'light'
          ? 'dark'
          : 'system'
    setPreference(next)
  }

  onMounted(() => {
    if (initialized) return
    initialized = true
    mediaQuery = window.matchMedia('(prefers-color-scheme: dark)')
    systemDark.value = mediaQuery.matches
    mediaQuery.addEventListener('change', onSystemThemeChange)
    applyTheme()
  })

  return { preference, isDark, naiveTheme, setPreference, cycleTheme }
}
