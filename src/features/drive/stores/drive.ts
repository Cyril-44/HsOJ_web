import { ref } from 'vue'
import { defineStore } from 'pinia'
export const useDriveStore = defineStore('drive', () => { const view = ref<'list' | 'grid'>('list'); const uploading = ref(0); return { view, uploading } })
