import { describe, expect, it } from 'vitest'
import { formatPrintMeta } from './meta'

describe('formatPrintMeta', () => {
  it('年龄带 · 标签 · 字数 · 本地生成日期', () => {
    const createdAt = new Date(2026, 11, 2, 12, 0, 0).toISOString()

    expect(
      formatPrintMeta({
        ageBand: '6-7',
        tags: ['勇气', '怕与安全感'],
        wordCount: 381,
        createdAt,
      }),
    ).toBe('6–7 岁 · 勇气 / 怕与安全感 · 约 381 字 · 生成于 2026-12-02')
  })

  it('8–10 岁带与单标签', () => {
    const createdAt = new Date(2026, 0, 31, 12, 0, 0).toISOString()

    expect(formatPrintMeta({ ageBand: '8-10', tags: ['友谊'], wordCount: 1024, createdAt })).toBe(
      '8–10 岁 · 友谊 · 约 1024 字 · 生成于 2026-01-31',
    )
  })

  it('新年龄带 8–9 与 10–12 也可打印', () => {
    const createdAt = new Date(2026, 11, 2, 12, 0, 0).toISOString()

    expect(formatPrintMeta({ ageBand: '8-9', tags: ['友谊'], wordCount: 500, createdAt })).toBe(
      '8–9 岁 · 友谊 · 约 500 字 · 生成于 2026-12-02',
    )
    expect(formatPrintMeta({ ageBand: '10-12', tags: ['公平'], wordCount: 800, createdAt })).toBe(
      '10–12 岁 · 公平 · 约 800 字 · 生成于 2026-12-02',
    )
  })
})
