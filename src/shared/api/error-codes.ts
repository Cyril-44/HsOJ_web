/**
 * 后端错误码目录（与后端权威错误码表一一对应）：error.code → i18n 词条
 * （apiError.*）。code 是给前端做本地化的键；message 是给开发者的英文
 * 说明，不直接展示；details 携带定位信息（field / fields / reason 等）。
 * 未收录的新码回退「操作失败（错误码 x）」，不展示英文原文。
 * 与 reference-audit 的 DYNAMIC_PREFIXES 保持同步。
 */
export const API_ERROR_KEYS: Record<string, string> = {
  invitation_unavailable: 'apiError.invitation_unavailable',
  invitation_password_invalid: 'apiError.invitation_password_invalid',
  history_conflict: 'apiError.history_conflict',
  history_evidence_only: 'apiError.history_evidence_only',
  file_history_conflict: 'apiError.file_history_conflict',
  invalid_input: 'apiError.invalid_input',
  unauthorized: 'apiError.unauthorized',
  registration_closed: 'auth.registrationClosed',
  forbidden: 'apiError.forbidden',
  not_found: 'apiError.not_found',
  invalid_share_password: 'apiError.invalid_share_password',
  internal_error: 'apiError.internal_error',
  storage_error: 'apiError.storage_error',
  database_error: 'apiError.database_error',
  rate_limited: 'apiError.rate_limited',
  request_too_large: 'apiError.request_too_large',
  upload_capacity_full: 'apiError.upload_capacity_full',
  upload_queue_canceled: 'apiError.upload_queue_canceled',
  reason_required: 'apiError.reason_required',
  slug_exists: 'apiError.slug_exists',
  problem_identity_changed: 'apiError.problem_identity_changed',
  active_translations: 'apiError.active_translations',
  email_exists: 'apiError.email_exists',
  already_registered: 'apiError.already_registered',
  invalid_credentials: 'apiError.invalid_credentials',
  revision_conflict: 'apiError.revision_conflict',
  drive_revision_conflict: 'apiError.drive_revision_conflict',
  path_exists: 'apiError.path_exists',
  invalid_destination: 'apiError.invalid_destination',
  invalid_idempotency_key: 'apiError.invalid_idempotency_key',
  idempotency_key_reused: 'apiError.idempotency_key_reused',
  idempotency_in_progress: 'apiError.idempotency_in_progress',
  recaptcha_required: 'apiError.recaptcha_required',
  recaptcha_failed: 'apiError.recaptcha_failed',
  recaptcha_unavailable: 'apiError.recaptcha_unavailable',
  recaptcha_unconfigured: 'apiError.recaptcha_unconfigured',
  judge_unavailable: 'apiError.judge_unavailable',
  submission_limit_exceeded: 'apiError.submission_limit_exceeded',
  scoreboard_hidden: 'apiError.scoreboard_hidden',
  contest_submission_required: 'apiError.contest_submission_required',
  contest_submission_locked: 'apiError.contest_submission_locked',
  contest_not_running: 'apiError.contest_not_running',
  not_registered: 'apiError.not_registered',
  discussion_locked: 'apiError.discussion_locked',
  blog_comments_locked: 'apiError.blog_comments_locked',
  join_closed: 'apiError.join_closed',
  domain_blacklisted: 'apiError.domain_blacklisted',
  owner_immovable: 'apiError.owner_immovable',
  translation_rate_limited: 'apiError.translation_rate_limited',
  unsupported_language: 'apiError.unsupported_language',
  problem_not_ready: 'apiError.problem_not_ready',
  judge_config_invalid: 'apiError.judge_config_invalid',
  partner_source_mismatch: 'apiError.partner_source_mismatch',
  testdata_unpublished: 'apiError.testdata_unpublished',
  rank_insufficient: 'apiError.rank_insufficient',
  promotion_requires_super_admin: 'apiError.promotion_requires_super_admin',
  permission_hierarchy_violation: 'apiError.permission_hierarchy_violation',
  conflicting_masks: 'apiError.conflicting_masks',
  invalid_problem_revision_state: 'apiError.invalid_problem_revision_state',
  remote_bank_unavailable: 'apiError.remote_bank_unavailable',
  import_invalid_url: 'apiError.import_invalid_url',
  import_html_page: 'apiError.import_html_page',
  import_not_found: 'apiError.import_not_found',
  import_forbidden: 'apiError.import_forbidden',
  import_rate_limited: 'apiError.import_rate_limited',
  import_too_large: 'apiError.import_too_large',
  import_unreachable: 'apiError.import_unreachable',
  import_upstream_error: 'apiError.import_upstream_error',
}

/** 已收录的错误码返回 i18n 键，否则 null（调用方按未知码处理）。 */
export function apiErrorMessageKey(code: string | undefined): string | null {
  if (!code) return null
  return API_ERROR_KEYS[code] ?? null
}

/** invalid_input 的 reason 细分 → 本地化说明（apiError.reason.*）。 */
export const API_ERROR_REASON_KEYS: Record<string, string> = {
  pattern: 'apiError.reason.pattern',
  length: 'apiError.reason.length',
  range: 'apiError.reason.range',
  format: 'apiError.reason.format',
}
