import { http, unwrapResponse } from '../../shared/api/http'
import type {
  LocalizedContent,
  PrivilegedReason,
  ProblemBank,
  ProblemBankInput,
  ProblemCreateRequest,
  ProblemDetail,
  ProblemEditorSnapshot,
  ProblemGrant,
  ProblemGrantInput,
  ProblemMetaUpdateRequest,
  ProblemPublishRequest,
  ProblemRevision,
  ProblemSummary,
  ProblemTag,
  ProblemType,
  IdeRunResult,
  LanguageCatalogEntry,
  BatchProblemGrants,
  TranslationTask,
  DeletedProblemSummary,
  ProblemUpdateRequest,
  RevisionReason,
  TestCase,
  TestCaseGroup,
  TestCaseGroupInput,
  TestCaseInput,
  TestdataCreateRequest,
  TestdataPatchRequest,
  TestdataRevision,
} from './types'

type List<T> = { items: T[] }
/** 服务端分页结果（/problems 偏移分页）。 */
type Paged<T> = { items: T[]; total: number; page: number; pageSize: number }

export const problemApi = {
  banks: () => unwrapResponse<List<ProblemBank>>(http.get('/problem-banks')),
  createBank: (payload: ProblemBankInput) =>
    unwrapResponse<ProblemBank>(http.post('/problem-banks', payload)),
  types: () => unwrapResponse<List<ProblemType>>(http.get('/problem-types')),
  /**
   * 标签字典（designed）：q 为大小写不敏感子串匹配，缺省返回最常用标签，
   * 供标签选择器自动补全。后端未上线时调用方需自行兜底（仅显示“新建”）。
   */
  tags: (query: { q?: string; limit?: number } = {}) =>
    unwrapResponse<List<ProblemTag>>(http.get('/tags', { params: query })),
  /** 语言全集（designed）：两级选择器的可选项。端点未上线时前端用内置目录回退。 */
  languageCatalog: () =>
    unwrapResponse<List<LanguageCatalogEntry>>(http.get('/languages')),
  /**
   * 题目列表。domainId 为归属域过滤（designed 契约）：`0` = 根域题目
   * + 经 expose 映像到全站的域内题目；团队/个人传对应 UUID。
   * 后端参数未上线时前端按 domainId/isGloballyExposed 客户端兜底。
   */
  list: (
    query: {
      domainId?: string
      ownerId?: string
      bankId?: string
      /** 多题库过滤（逗号分隔；命中任一）。 */
      bankIds?: string
      q?: string
      difficulty?: number
      tags?: string
      visibility?: string
      page?: number
      pageSize?: number
    } = {},
  ) =>
    unwrapResponse<Paged<ProblemSummary>>(
      http.get('/problems', { params: query }),
    ),
  create: (payload: ProblemCreateRequest) =>
    unwrapResponse<ProblemDetail>(http.post('/problems', payload)),
  editor: (slug: string) =>
    unwrapResponse<ProblemEditorSnapshot>(http.get(`/problems/${slug}/editor`)),
  detail: (slug: string) =>
    unwrapResponse<ProblemDetail>(http.get(`/problems/${slug}`)),
  update: (slug: string, payload: ProblemUpdateRequest) =>
    unwrapResponse<ProblemDetail>(http.patch(`/problems/${slug}`, payload)),
  /**
   * 可变元数据更新（标签/难度，designed）：不产生题目修订，
   * tags 全量替换、未知标签名即时入字典。
   */
  updateMeta: (slug: string, payload: ProblemMetaUpdateRequest) =>
    unwrapResponse<ProblemDetail>(
      http.patch(`/problems/${slug}/meta`, payload),
    ),
  retract: (slug: string, payload: PrivilegedReason) =>
    http.delete(`/problems/${slug}`, { data: payload }).then(() => undefined),
  restore: (slug: string, payload: PrivilegedReason) =>
    unwrapResponse<ProblemDetail>(
      http.post(`/problems/${slug}/restore`, payload),
    ),
  /**
   * 题目回收站（designed 契约）：全部已删除（retracted）题目，
   * 管理员专用；恢复复用 restore。端点未上线时页面显示可重试错误。
   */
  trash: (query: { q?: string; page?: number; pageSize?: number } = {}) =>
    unwrapResponse<Paged<DeletedProblemSummary>>(
      http.get('/admin/problems/trash', { params: query }),
    ),
  /** 发起 LLM 翻译（202 任务；429 普通用户超 1h/3 题；503 服务未配置）。 */
  translate: (
    slug: string,
    payload: { targetLocale: string; sourceBranch?: string },
  ) =>
    unwrapResponse<TranslationTask>(
      http.post(`/problems/${slug}/translate`, payload),
    ),
  /** 轮询翻译任务直至 done/failed。 */
  translateTask: (taskId: string) =>
    unwrapResponse<TranslationTask>(http.get(`/translate/tasks/${taskId}`)),
  /** 在线 IDE：同步编译运行一个样例输入，等待结果且不设固定超时。 */
  ideRun: (
    slug: string,
    payload: { language: string; source: string; input: string },
  ) =>
    unwrapResponse<IdeRunResult>(
      http.post(`/problems/${slug}/ide/run`, payload, { timeout: 0 }),
    ),
  revisions: (slug: string) =>
    unwrapResponse<List<ProblemRevision>>(
      http.get(`/problems/${slug}/revisions`),
    ),
  restoreRevision: (
    slug: string,
    revisionId: string,
    payload: PrivilegedReason,
  ) =>
    unwrapResponse<ProblemDetail>(
      http.post(`/problems/${slug}/revisions/${revisionId}/restore`, payload),
    ),
  publish: (slug: string, payload: ProblemPublishRequest) =>
    unwrapResponse<ProblemDetail>(
      http.post(`/problems/${slug}/publish`, payload),
    ),
  /**
   * 平台管理员将域内题目提升为全站可见（exposed=true 跨越域墙），
   * 或恢复域边界（exposed=false）。原因必填，写入审计。
   */
  expose: (slug: string, payload: { exposed: boolean; reason: string }) =>
    unwrapResponse<ProblemDetail>(
      http.post(`/problems/${slug}/expose`, payload),
    ),
  branches: (slug: string) =>
    unwrapResponse<List<LocalizedContent>>(
      http.get(`/problems/${slug}/branches`),
    ),
  replaceBranch: (slug: string, payload: LocalizedContent) =>
    unwrapResponse<ProblemDetail>(
      http.post(`/problems/${slug}/branches`, payload),
    ),
  updateBranch: (slug: string, branch: string, payload: LocalizedContent) =>
    unwrapResponse<ProblemDetail>(
      http.patch(
        `/problems/${slug}/branches/${encodeURIComponent(branch)}`,
        payload,
      ),
    ),
  deleteBranch: (slug: string, branch: string, payload: RevisionReason) =>
    unwrapResponse<ProblemDetail>(
      http.delete(`/problems/${slug}/branches/${encodeURIComponent(branch)}`, {
        data: payload,
      }),
    ),
  testdataRevisions: (slug: string) =>
    unwrapResponse<List<TestdataRevision>>(
      http.get(`/problems/${slug}/testdata-revisions`),
    ),
  createTestdataRevision: (slug: string, payload: TestdataCreateRequest) =>
    unwrapResponse<TestdataRevision>(
      http.post(`/problems/${slug}/testdata-revisions`, payload),
    ),
  testdataRevision: (slug: string, id: string) =>
    unwrapResponse<TestdataRevision>(
      http.get(`/problems/${slug}/testdata-revisions/${id}`),
    ),
  patchTestdataRevision: (
    slug: string,
    id: string,
    payload: TestdataPatchRequest,
  ) =>
    unwrapResponse<TestdataRevision>(
      http.patch(`/problems/${slug}/testdata-revisions/${id}`, payload),
    ),
  publishTestdataRevision: (
    slug: string,
    id: string,
    payload: PrivilegedReason,
  ) =>
    unwrapResponse<TestdataRevision>(
      http.post(`/problems/${slug}/testdata-revisions/${id}/publish`, payload),
    ),
  testGroups: (slug: string, revisionId: string) =>
    unwrapResponse<List<TestCaseGroup>>(
      http.get(`/problems/${slug}/testdata-revisions/${revisionId}/groups`),
    ),
  addTestGroup: (
    slug: string,
    revisionId: string,
    payload: TestCaseGroupInput,
  ) =>
    unwrapResponse<TestdataRevision>(
      http.post(
        `/problems/${slug}/testdata-revisions/${revisionId}/groups`,
        payload,
      ),
    ),
  testCases: (slug: string, revisionId: string) =>
    unwrapResponse<List<TestCase>>(
      http.get(`/problems/${slug}/testdata-revisions/${revisionId}/cases`),
    ),
  addTestCase: (
    slug: string,
    revisionId: string,
    groupId: string,
    payload: TestCaseInput,
  ) =>
    unwrapResponse<TestdataRevision>(
      http.post(
        `/problems/${slug}/testdata-revisions/${revisionId}/groups/${groupId}/cases`,
        payload,
      ),
    ),
  updateTestCase: (caseId: string, payload: TestCaseInput) =>
    unwrapResponse<TestdataRevision>(
      http.patch(`/testcases/${caseId}`, payload),
    ),
  deleteTestCase: (caseId: string, payload: RevisionReason) =>
    unwrapResponse<TestdataRevision>(
      http.delete(`/testcases/${caseId}`, { data: payload }),
    ),
  grants: (slug: string) =>
    unwrapResponse<List<ProblemGrant>>(http.get(`/problems/${slug}/grants`)),
  batchGrants: (slug: string, payload: BatchProblemGrants) =>
    unwrapResponse<List<ProblemGrant>>(
      http.post(`/problems/${slug}/grants/batch`, payload),
    ),
  addGrant: (slug: string, payload: ProblemGrantInput) =>
    unwrapResponse<List<ProblemGrant>>(
      http.post(`/problems/${slug}/grants`, payload),
    ),
  updateGrant: (slug: string, grantId: string, payload: ProblemGrantInput) =>
    unwrapResponse<List<ProblemGrant>>(
      http.patch(`/problems/${slug}/grants/${grantId}`, payload),
    ),
  deleteGrant: (slug: string, grantId: string, payload: PrivilegedReason) =>
    unwrapResponse<List<ProblemGrant>>(
      http.delete(`/problems/${slug}/grants/${grantId}`, { data: payload }),
    ),
}
