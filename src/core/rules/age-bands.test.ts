import { describe, expect, it } from 'vitest'
import { AGE_BANDS, HARD_WORD_COUNT } from './age-bands'

describe('年龄带参数', () => {
  it('两档共同的字数硬边界为 300–800', () => {
    expect(HARD_WORD_COUNT).toEqual({ min: 300, max: 800 })
  })

  it('6–7 岁参数与 spec §4.5 表格一致', () => {
    const band = AGE_BANDS['6-7']

    expect(band.ageBand).toBe('6-7')
    expect(band.label).toBe('6–7 岁')
    expect(band.wordCount).toEqual({ targetMin: 350, targetMax: 550 })
    expect(band.sentence).toEqual({ averageMin: 8, averageMax: 12, maxLength: 20 })
    expect(band.structure).toBe('三段式为主')
    expect(band.reversal).toBe('事实反转（误会、影子、巧合）')
    expect(band.fear).toBe('可命名、可解释、可解除')
    expect(band.vocabulary).toEqual({ commonChars: 1600, coveragePercent: 90 })
    expect(band.humor).toEqual(['动作错位', '夸张', '重复变奏'])
  })

  it('8–10 岁参数与 spec §4.5 表格一致', () => {
    const band = AGE_BANDS['8-10']

    expect(band.ageBand).toBe('8-10')
    expect(band.label).toBe('8–10 岁')
    expect(band.wordCount).toEqual({ targetMin: 500, targetMax: 750 })
    expect(band.sentence).toEqual({ averageMin: 12, averageMax: 18, maxLength: 28 })
    expect(band.structure).toBe('三段式 + 可回看反转')
    expect(band.reversal).toBe('认知反转、善意谎言')
    expect(band.fear).toBe('可写社交性痛苦，但必须有一次「被看见」')
    expect(band.vocabulary).toEqual({ commonChars: 2500, coveragePercent: 95 })
    expect(band.humor).toEqual(['双关', '谐音', '反讽', '明知故问'])
  })

  it('常量在运行时只读', () => {
    expect(Object.isFrozen(AGE_BANDS)).toBe(true)
    expect(Object.isFrozen(AGE_BANDS['6-7'])).toBe(true)
    expect(Object.isFrozen(AGE_BANDS['6-7'].wordCount)).toBe(true)
    expect(Object.isFrozen(AGE_BANDS['6-7'].sentence)).toBe(true)
    expect(Object.isFrozen(AGE_BANDS['6-7'].vocabulary)).toBe(true)
    expect(Object.isFrozen(AGE_BANDS['6-7'].humor)).toBe(true)
    expect(Object.isFrozen(AGE_BANDS['8-10'].humor)).toBe(true)
  })
})
