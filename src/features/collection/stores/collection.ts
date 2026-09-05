import { ref } from 'vue'
import { defineStore } from 'pinia'
export const useCollectionStore = defineStore('collection', () => { const activeFolder = ref<string | null>(null); return { activeFolder } })
