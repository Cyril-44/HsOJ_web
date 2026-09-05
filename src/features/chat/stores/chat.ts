import { ref } from 'vue'
import { defineStore } from 'pinia'
import type { ChatMessage } from '../types'
export const useChatStore = defineStore('chat', () => { const messages = ref<ChatMessage[]>([]); return { messages } })
