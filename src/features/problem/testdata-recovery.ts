import { watch } from 'vue'
import { resourceGeneration } from '../../shared/files/resources'
const prefix = 'oj.testdata-draft:'
export function clearTestdataRecovery() {
  for (let index = localStorage.length - 1; index >= 0; index--) {
    const key = localStorage.key(index)
    if (key?.startsWith(prefix)) localStorage.removeItem(key)
  }
}
// Registered once at module scope, so logout also clears drafts after leaving the editor.
watch(resourceGeneration, clearTestdataRecovery, { flush: 'sync' })
