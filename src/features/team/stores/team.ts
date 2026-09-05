import { ref } from 'vue'
import { defineStore } from 'pinia'
import type { UserRole } from '../../../shared/types'

export const useTeamStore = defineStore('team', () => {
  const currentSlug = ref('alpha')
  const currentRole = ref<UserRole>('owner')
  return { currentSlug, currentRole }
})
