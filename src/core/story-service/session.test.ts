import { describe, expect, it } from 'vitest'
import { normalizeGenerateInput } from './session'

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
    expect(() => normalizeGenerateInput({ ageBand: '3-4', mode: 'surprise' })).toThrow(
      /年龄带/u,
    )
  })
})