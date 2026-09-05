import { ref } from 'vue'

export type NavigationMode = 'top' | 'side'

const mode = ref<NavigationMode>(
  (localStorage.getItem('oj.navigation.mode') as NavigationMode | null) ?? 'top',
)
const collapsed = ref(localStorage.getItem('oj.navigation.collapsed') === 'true')

export function useNavigation() {
  function setMode(next: NavigationMode) {
    mode.value = next
    localStorage.setItem('oj.navigation.mode', next)
  }

  function toggleCollapsed() {
    collapsed.value = !collapsed.value
    localStorage.setItem('oj.navigation.collapsed', String(collapsed.value))
  }

  return { mode, collapsed, setMode, toggleCollapsed }
}
