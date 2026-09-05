import { defineStore } from 'pinia'
import { ref } from 'vue'
import type { Workspace } from '../../../shared/types'

export const useWorkspaceStore = defineStore('workspace', () => {
  const current = ref<Workspace>({ type: 'personal', id: 'personal' })
  return { current }
})
