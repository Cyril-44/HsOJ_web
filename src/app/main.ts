import { createApp } from 'vue'
import { createPinia } from 'pinia'
import {
  create,
  NAlert,
  NButton,
  NCard,
  NCheckbox,
  NCheckboxGroup,
  NDataTable,
  NDatePicker,
  NInput,
  NModal,
  NSelect,
  NTag,
  NTooltip,
} from 'naive-ui'
import App from './App.vue'
import router from './router'
import { i18n } from '../shared/i18n'
import { vPermission } from '../shared/domain/vPermission'
import { installClickRipple } from '../shared/ui/ripple'
import { ensureMarkdownEditorReady } from '../shared/markdown/editor-assets'
import { installBrowserCiHooks } from './ci-hooks'
import '../shared/styles.css'

void ensureMarkdownEditorReady()

const naive = create({
  components: [
    NAlert,
    NButton,
    NCard,
    NCheckbox,
    NCheckboxGroup,
    NDataTable,
    NDatePicker,
    NInput,
    NModal,
    NSelect,
    NTag,
    NTooltip,
  ],
})

installClickRipple()

if (import.meta.env.VITE_BROWSER_CI_HOOKS === 'true') {
  installBrowserCiHooks()
}

createApp(App)
  .use(createPinia())
  .use(router)
  .use(i18n)
  .use(naive)
  .directive('permission', vPermission)
  .mount('#app')
