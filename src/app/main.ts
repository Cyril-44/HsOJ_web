import { createApp } from 'vue'
import { createPinia } from 'pinia'
import { create, NButton, NCard } from 'naive-ui'
import App from './App.vue'
import router from './router'
import { i18n } from '../shared/i18n'
import '../shared/styles.css'

const naive = create({ components: [NButton, NCard] })
createApp(App).use(createPinia()).use(router).use(i18n).use(naive).mount('#app')
