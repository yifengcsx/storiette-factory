import { describe, expect, it } from 'vitest'
import {
  MAX_PREFERRED_TAGS,
  parsePreferredTags,
  parseProtagonistType,
  PROTAGONIST_TYPE_LABELS,
} from './generation-input'

function expectInvalidInput(run: () => unknown, message: string): void {
  try {
    run()
  } catch (error) {
    expect(error).toMatchObject({ code: 'E_INVALID_INPUT', message })
    return
  }
  throw new Error('未抛 E_INVALID_INPUT')
}

describe('生成入参共享规则', () => {
  it('方向上限常量与 spec §3 一致（3 个）', () => {
    expect(MAX_PREFERRED_TAGS).toBe(3)
  })

  it('方向：缺省与空数组都是 null，去重且保持选择顺序', () => {
    expect(parsePreferredTags(undefined)).toBeNull()
    expect(parsePreferredTags([])).toBeNull()
    expect(parsePreferredTags(['勇气', '勇气', '好奇心'])).toEqual(['勇气', '好奇心'])
  })

  it('方向：拒绝非数组、非 25 标签与去重后超限，文案与错误码固定', () => {
    expectInvalidInput(() => parsePreferredTags('勇气'), '主题方向必须是数组')
    expectInvalidInput(
      () => parsePreferredTags(['不存在的标签']),
      '主题方向只能从 25 个主题标签里选',
    )
    expectInvalidInput(() => parsePreferredTags([3]), '主题方向只能从 25 个主题标签里选')
    expectInvalidInput(
      () => parsePreferredTags(['勇气', '好奇心', '机智', '分享']),
      '主题方向最多选 3 个',
    )
  })

  it('主角类型：三值原样返回，缺省返回 undefined 交给调用方定默认', () => {
    for (const type of ['any', 'human', 'animal'] as const) {
      expect(parseProtagonistType(type)).toBe(type)
    }
    expect(parseProtagonistType(undefined)).toBeUndefined()
  })

  it('主角类型标签：三值中文名与 UI 三选、用户消息共用同一份', () => {
    expect(PROTAGONIST_TYPE_LABELS).toEqual({ any: '不限', human: '人类', animal: '动物' })
  })

  it('主角类型：非法值抛 E_INVALID_INPUT 并列出三值', () => {
    expectInvalidInput(() => parseProtagonistType('robot'), '主角类型只能是 any、human 或 animal')
    expectInvalidInput(() => parseProtagonistType(3), '主角类型只能是 any、human 或 animal')
  })
})
