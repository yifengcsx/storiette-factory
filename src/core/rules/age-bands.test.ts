import { describe, expect, it } from 'vitest'
import { AGE_BANDS } from './age-bands'

describe('年龄带参数', () => {
  it('恰好四条：三个新带与只读旧值 8–10', () => {
    expect(Object.keys(AGE_BANDS).sort()).toEqual(['10-12', '6-7', '8-10', '8-9'].sort())
  })

  it('6–7 岁参数冻结，硬边界 300–600', () => {
    const band = AGE_BANDS['6-7']

    expect(band.ageBand).toBe('6-7')
    expect(band.label).toBe('6–7 岁')
    expect(band.wordCount).toEqual({ targetMin: 350, targetMax: 550, hardMin: 300, hardMax: 600 })
    expect(band.sentence).toEqual({ averageMin: 8, averageMax: 12, maxLength: 20 })
    expect(band.structure).toBe('三段式为主')
    expect(band.reversal).toBe('事实反转（误会、影子、巧合）')
    expect(band.fear).toBe('可命名、可解释、可解除')
    expect(band.vocabulary).toEqual({ commonChars: 1600, coveragePercent: 90 })
    expect(band.humor).toEqual(['动作错位', '夸张', '重复变奏'])
  })

  it('8–9 岁参数与 spec §2 表格一致，硬边界 300–650', () => {
    const band = AGE_BANDS['8-9']

    expect(band.ageBand).toBe('8-9')
    expect(band.label).toBe('8–9 岁')
    expect(band.wordCount).toEqual({ targetMin: 400, targetMax: 600, hardMin: 300, hardMax: 650 })
    expect(band.sentence).toEqual({ averageMin: 12, averageMax: 17, maxLength: 25 })
    expect(band.structure).toBe('三段式为主 + 六拍简化')
    expect(band.reversal).toBe('事实反转 + 单层认知反转')
    expect(band.fear).toBe('一次社交性痛苦，必须被看见并由主角解决')
    expect(band.vocabulary).toEqual({ commonChars: 1600, coveragePercent: 92 })
    expect(band.humor).toEqual(['动作错位', '夸张', '重复变奏', '简单谐音/谜语', '明知故问'])
  })

  it('10–12 岁参数与 spec §2 表格一致，硬边界 500–900', () => {
    const band = AGE_BANDS['10-12']

    expect(band.ageBand).toBe('10-12')
    expect(band.label).toBe('10–12 岁')
    expect(band.wordCount).toEqual({ targetMin: 600, targetMax: 850, hardMin: 500, hardMax: 900 })
    expect(band.sentence).toEqual({ averageMin: 15, averageMax: 20, maxLength: 30 })
    expect(band.structure).toBe('六拍完整 + 三段式可选')
    expect(band.reversal).toBe('认知反转、善意谎言、双线对比')
    expect(band.fear).toBe('复杂社会性冲突，双视角、被看见、不靠成人裁决')
    expect(band.vocabulary).toEqual({ commonChars: 2500, coveragePercent: 95 })
    expect(band.humor).toEqual(['双关', '谐音', '有线索的反讽', '明知故问', '自嘲', '荒诞'])
  })

  it('旧 8–10 只读参数保留原值，硬边界 300–800', () => {
    const band = AGE_BANDS['8-10']

    expect(band.ageBand).toBe('8-10')
    expect(band.label).toBe('8–10 岁')
    expect(band.wordCount).toEqual({ targetMin: 500, targetMax: 750, hardMin: 300, hardMax: 800 })
    expect(band.sentence).toEqual({ averageMin: 12, averageMax: 18, maxLength: 28 })
    expect(band.structure).toBe('三段式 + 可回看反转')
    expect(band.reversal).toBe('认知反转、善意谎言')
    expect(band.fear).toBe('可写社交性痛苦，但必须有一次「被看见」')
    expect(band.vocabulary).toEqual({ commonChars: 2500, coveragePercent: 95 })
    expect(band.humor).toEqual(['双关', '谐音', '反讽', '明知故问'])
  })

  it('常量在运行时只读', () => {
    expect(Object.isFrozen(AGE_BANDS)).toBe(true)
    for (const band of Object.values(AGE_BANDS)) {
      expect(Object.isFrozen(band)).toBe(true)
      expect(Object.isFrozen(band.wordCount)).toBe(true)
      expect(Object.isFrozen(band.sentence)).toBe(true)
      expect(Object.isFrozen(band.vocabulary)).toBe(true)
      expect(Object.isFrozen(band.humor)).toBe(true)
    }
  })
})
