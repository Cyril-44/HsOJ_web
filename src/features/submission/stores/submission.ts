import { ref } from 'vue'
import { defineStore } from 'pinia'
export const useSubmissionStore = defineStore('submission', () => { const recent = ref<string[]>([]); function track(id: string) { recent.value.unshift(id) }; return { recent, track } })
