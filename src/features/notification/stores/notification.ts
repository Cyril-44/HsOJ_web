import { ref } from 'vue'
import { defineStore } from 'pinia'
export const useNotificationStore = defineStore('notification', () => { const unread = ref(0); return { unread } })
