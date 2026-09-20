import { describe, expect, it } from 'vitest'
import { i18n } from '../i18n'
import {
  validateConfirmed,
  validateDisplayName,
  validateEmail,
  validatePassword,
  validateSlug,
  validateUUID,
} from './validation'

/** 校验器返回的是已翻译文案；断言只看“是否有错 + 与词条库一致”。 */
function expectIssue(result: string | null, key: string, params: Record<string, unknown> = {}) {
  expect(result).toBe(i18n.global.t(key, params) as string)
}

describe('validateEmail', () => {
  it('合法邮箱通过，空值/格式/超长各自报错', () => {
    expect(validateEmail('probe@example.com')).toBeNull()
    expectIssue(validateEmail(''), 'validation.required')
    expectIssue(validateEmail('plainaddress'), 'validation.emailInvalid')
    expectIssue(validateEmail('a@b'), 'validation.emailInvalid')
    expectIssue(validateEmail('a b@example.com'), 'validation.emailInvalid')
    expectIssue(
      validateEmail(`${'a'.repeat(320)}@example.com`),
      'validation.emailTooLong',
      { max: 320 },
    )
  })
})

describe('validatePassword', () => {
  it('12–72 通过；过短/过长分别报错', () => {
    expect(validatePassword('a-secure-pass')).toBeNull()
    expect(validatePassword('a'.repeat(72))).toBeNull()
    expectIssue(validatePassword(''), 'validation.required')
    expectIssue(validatePassword('short'), 'validation.passwordMin', { min: 12 })
    expectIssue(validatePassword('a'.repeat(73)), 'validation.passwordMax', { max: 72 })
  })
})

describe('validateDisplayName / validateSlug / validateUUID', () => {
  it('显示名称：非空且 ≤128', () => {
    expect(validateDisplayName('Cyril')).toBeNull()
    expectIssue(validateDisplayName('  '), 'validation.required')
    expectIssue(validateDisplayName('x'.repeat(129)), 'validation.displayNameMax', {
      max: 128,
    })
  })

  it('slug：与后端 pattern 严格一致（含最短两位规则）', () => {
    expect(validateSlug('two-sum')).toBeNull()
    expect(validateSlug('a1_b-2')).toBeNull()
    expectIssue(validateSlug('a'), 'validation.slugInvalid')
    expectIssue(validateSlug('Upper'), 'validation.slugInvalid')
    expectIssue(validateSlug('-lead'), 'validation.slugInvalid')
    expectIssue(validateSlug('has space'), 'validation.slugInvalid')
  })

  it('UUID：标准 8-4-4-4-12', () => {
    expect(validateUUID('00000000-0000-4000-8000-000000000001')).toBeNull()
    expectIssue(validateUUID('not-a-uuid'), 'validation.uuidInvalid')
  })
})

describe('validateConfirmed', () => {
  it('一致为 null，不一致报错', () => {
    expect(validateConfirmed('same', 'same')).toBeNull()
    expectIssue(validateConfirmed('a', 'b'), 'validation.passwordMismatch')
  })
})
