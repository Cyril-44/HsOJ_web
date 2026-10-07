import axios from 'axios'
import { getApiErrorMessage } from '../../shared/api/http'

/**
 * 提交 400 的文案组装：只有后端明确指出双源形态不匹配
 * （partner_source_mismatch）时才加双源提示前缀；其余 400
 * （测试数据未发布/语言门禁/配置无效等）直接展示准确的目录文案。
 */
export function submissionSourceError(
  error: unknown,
  hadPartner: boolean,
  t: (key: string) => string,
) {
  const detail = getApiErrorMessage(error)
  if (!axios.isAxiosError(error) || error.response?.status !== 400)
    return detail
  const code = (error.response.data as { error?: { code?: string } })?.error
    ?.code
  if (code === 'partner_source_mismatch')
    return `${t(hadPartner ? 'judgeConfig.partnerRejected' : 'judgeConfig.noPartner')} ${detail}`
  return detail
}
