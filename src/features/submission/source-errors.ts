import axios from 'axios'
import { getApiErrorMessage } from '../../shared/api/http'
export function submissionSourceError(
  error: unknown,
  hadPartner: boolean,
  t: (key: string) => string,
) {
  const detail = getApiErrorMessage(error)
  return axios.isAxiosError(error) && error.response?.status === 400
    ? `${t(hadPartner ? 'judgeConfig.partnerRejected' : 'judgeConfig.noPartner')} ${detail}`
    : detail
}
