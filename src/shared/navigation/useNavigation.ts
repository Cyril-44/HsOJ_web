import { ref } from 'vue'

export type NavigationMode = 'top' | 'side'

const mode = ref<NavigationMode>(
  (localStorage.getItem('oj.navigation.mode') as NavigationMode | null) ?? 'top',
)
const collapsed = ref(localStorage.getItem('oj.navigation.collapsed') === 'true')
const pinned = ref(localStorage.getItem('oj.navigation.pinned') === 'true')
const drawerOpen = ref(true)

export function useNavigation() {
  function setMode(next: NavigationMode) {
    mode.value = next
    localStorage.setItem('oj.navigation.mode', next)
    if (next === 'side') drawerOpen.value = true
  }

  function toggleCollapsed() {
    collapsed.value = !collapsed.value
    localStorage.setItem('oj.navigation.collapsed', String(collapsed.value))
  }

  function setPinned(next: boolean) {
    pinned.value = next
    localStorage.setItem('oj.navigation.pinned', String(next))
    drawerOpen.value = true
  }

  function toggleDrawer() {
    drawerOpen.value = !drawerOpen.value
  }

  return { mode, collapsed, pinned, drawerOpen, setMode, toggleCollapsed, setPinned, toggleDrawer }
}
