import { ref } from 'vue'
import { defineStore } from 'pinia'
export const usePersonalProblemStore = defineStore('personal-problem', () => { const drafts = ref<string[]>([]); return { drafts } })
