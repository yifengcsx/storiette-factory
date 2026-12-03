import { describe, expect, it } from 'vitest'
import { normalizeGenerateInput } from './session'

describe('normalizeGenerateInput 主题方向', () => {
  it('随机惊喜接受 1–3 个合法主题标签并去重，顺序保持', () => {
    expect(
      normalizeGenerateInput({
        ageBand: '6-7',
        mode: 'surprise',
        preferredTags: ['勇气', '勇气', '好奇心'],
      }).preferredTags,
    ).toEqual(['勇气', '好奇心'])

    expect(
      normalizeGenerateInput({ ageBand: '6-7', mode: 'surprise', preferredTags: ['失去'] })
        .preferredTags,
    ).toEqual(['失去'])
    expect(
      normalizeGenerateInput({
        ageBand: '8-9',
        mode: 'surprise',
        preferredTags: ['勇气', '好奇心', '机智'],
      }).preferredTags,
    ).toEqual(['勇气', '好奇心', '机智'])
  })

  it('去重后 4 个 → E_INVALID_INPUT；未去重的 4 个也一样', () => {
    expect(() =>
      normalizeGenerateInput({
        ageBand: '6-7',
        mode: 'surprise',
        preferredTags: ['勇气', '好奇心', '机智', '分享'],
      }),
    ).toThrow(/主题方向最多选 3 个/u)

    expect(() =>
      normalizeGenerateInput({
        ageBand: '6-7',
        mode: 'surprise',
        preferredTags: ['勇气', '勇气', '好奇心', '机智', '分享'],
      }),
    ).toThrow(/主题方向最多选 3 个/u)
  })

  it('空数组视为无方向，返回 null', () => {
    expect(
      normalizeGenerateInput({ ageBand: '6-7', mode: 'surprise', preferredTags: [] }).preferredTags,
    ).toBeNull()
    expect(normalizeGenerateInput({ ageBand: '6-7', mode: 'surprise' }).preferredTags).toBeNull()
  })

  it('非法标签与非数组 → E_INVALID_INPUT，并指向 25 个主题标签', () => {
    expect(() =>
      normalizeGenerateInput({
        ageBand: '6-7',
        mode: 'surprise',
        preferredTags: ['不存在的标签'],
      }),
    ).toThrow(/主题方向只能从 25 个主题标签里选/u)
    expect(() =>
      normalizeGenerateInput({ ageBand: '6-7', mode: 'surprise', preferredTags: '勇气' }),
    ).toThrow(/主题方向必须是数组/u)
    expect(() =>
      normalizeGenerateInput({ ageBand: '6-7', mode: 'surprise', preferredTags: [3] }),
    ).toThrow(/主题方向只能从 25 个主题标签里选/u)
  })

  it('灵感模式忽略合法方向，但仍拒绝非法形状', () => {
    expect(
      normalizeGenerateInput({
        ageBand: '6-7',
        mode: 'inspiration',
        inspiration: '一条红围巾',
        preferredTags: ['勇气'],
      }).preferredTags,
    ).toBeNull()

    expect(() =>
      normalizeGenerateInput({
        ageBand: '6-7',
        mode: 'inspiration',
        inspiration: '一条红围巾',
        preferredTags: ['不存在的标签'],
      }),
    ).toThrow(/主题方向只能从 25 个主题标签里选/u)
  })
})

describe('normalizeGenerateInput 年龄带', () => {
  it('接受三个新年龄带', () => {
    for (const ageBand of ['6-7', '8-9', '10-12'] as const) {
      expect(normalizeGenerateInput({ ageBand, mode: 'surprise' }).ageBand).toBe(ageBand)
    }
  })

  it('拒绝只读旧值 8-10，并列出三个新带', () => {
    expect(() => normalizeGenerateInput({ ageBand: '8-10', mode: 'surprise' })).toThrow(
      /年龄带只能是 6-7、8-9 或 10-12/u,
    )
  })

  it('拒绝未知年龄带', () => {
    expect(() => normalizeGenerateInput({ ageBand: '3-4', mode: 'surprise' })).toThrow(/年龄带/u)
  })
})

describe('normalizeGenerateInput 主角类型', () => {
  it('随机惊喜接受 any/human/animal 三值，缺省为 any', () => {
    for (const protagonistType of ['any', 'human', 'animal'] as const) {
      expect(
        normalizeGenerateInput({ ageBand: '6-7', mode: 'surprise', protagonistType })
          .protagonistType,
      ).toBe(protagonistType)
    }

    expect(
      normalizeGenerateInput({ ageBand: '6-7', mode: 'surprise' }).protagonistType,
    ).toBe('any')
  })

  it('非法值 → E_INVALID_INPUT，错误消息列出三值', () => {
    expect(() =>
      normalizeGenerateInput({ ageBand: '6-7', mode: 'surprise', protagonistType: 'robot' }),
    ).toThrow(/主角类型只能是 any、human 或 animal/u)
    expect(() =>
      normalizeGenerateInput({ ageBand: '6-7', mode: 'surprise', protagonistType: 3 }),
    ).toThrow(/主角类型只能是 any、human 或 animal/u)
  })

  it('灵感模式忽略主角类型并归一为 any，但仍拒绝非法形状', () => {
    expect(
      normalizeGenerateInput({
        ageBand: '6-7',
        mode: 'inspiration',
        inspiration: '一条红围巾',
        protagonistType: 'human',
      }).protagonistType,
    ).toBe('any')

    expect(() =>
      normalizeGenerateInput({
        ageBand: '6-7',
        mode: 'inspiration',
        inspiration: '一条红围巾',
        protagonistType: 'dragon',
      }),
    ).toThrow(/主角类型只能是 any、human 或 animal/u)
  })
})
