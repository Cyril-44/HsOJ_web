import { onBeforeUnmount, reactive, watch } from 'vue'
import { getApiErrorMessage } from '../../shared/api/http'
import { contestApi } from './api'
import type { ContestBatch, ContestBatchPage } from './types'

export function useBatchRuns(
  contestId: () => string,
  include?: (run: ContestBatch) => boolean,
) {
  let request: AbortController | undefined
  const runs = reactive({
    page: null as ContestBatchPage | null,
    loading: false,
    error: '',
    load,
  })

  function reset() {
    request?.abort()
    runs.page = null
    runs.loading = false
    runs.error = ''
  }
  watch(contestId, reset)
  onBeforeUnmount(reset)

  async function load(page = 1) {
    request?.abort()
    const controller = new AbortController()
    request = controller
    runs.loading = true
    runs.error = ''
    try {
      const result = await contestApi.batchTests(
        contestId(),
        { page, pageSize: 20 },
        controller.signal,
      )
      if (controller.signal.aborted) return
      if (include) result.items = result.items.filter(include)
      runs.page = result
      return result
    } catch (cause) {
      if (!controller.signal.aborted) runs.error = getApiErrorMessage(cause)
    } finally {
      if (!controller.signal.aborted) runs.loading = false
    }
  }

  return runs
}
