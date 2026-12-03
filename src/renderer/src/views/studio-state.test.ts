import { describe, expect, it } from 'vitest'
import type { IllustrationStatus } from '@core/contracts'
import {
  AGE_BAND_OPTIONS,
  ageBandLabel,
  applyIllustrationEvent,
  canCreateFromInspiration,
  canSkipIllustration,
  countSkippedSlots,
  describeMissingSettings,
  failureStageLabel,
  inspirationLength,
  phaseLabel,
  previewMetaText,
  safeServiceMessage,
  skippedSlotsNote,
  type IllustrationSlot,
} from './studio-state'

describe('phaseLabel', () => {
  it('四阶段分别映射到 spec §3 的中文文案', () => {
    expect(phaseLabel('generating')).toBe('正在创作…')
    expect(phaseLabel('validating')).toBe('正在自检…')
    expect(phaseLabel('rewriting')).toBe('正在修改…')
    expect(phaseLabel('illustrating')).toBe('正在画插图…')
  })
})

describe('inspirationLength / canCreateFromInspiration', () => {
  it('按 Unicode 码点计数，emoji 不被算成两个字符', () => {
    expect(inspirationLength('🦊')).toBe(1)
  })

  it('100 字可创作，101 字不可创作', () => {
    expect(canCreateFromInspiration('山'.repeat(100))).toBe(true)
    expect(canCreateFromInspiration('山'.repeat(101))).toBe(false)
  })

  it('空白灵感不可创作', () => {
    expect(canCreateFromInspiration('')).toBe(false)
    expect(canCreateFromInspiration('   ')).toBe(false)
  })

  it('字数按 trim 后的文本计', () => {
    expect(inspirationLength('  小狐狸  ')).toBe(3)
  })
})

function slot(sceneIndex: number, status: IllustrationStatus, attempt = 1): IllustrationSlot {
  return { sceneIndex, status, attempt }
}

describe('canSkipIllustration', () => {
  it('首次失败（attempt 1）不显示跳过', () => {
    expect(canSkipIllustration([slot(0, 'failed', 1), slot(1, 'ready')], 0)).toBe(false)
  })

  it('连续失败 2 次且其他场景已有成品时显示跳过', () => {
    expect(canSkipIllustration([slot(0, 'failed', 2), slot(1, 'ready')], 0)).toBe(true)
  })

  it('连续失败 2 次且还有其他未决场景时显示跳过', () => {
    expect(
      canSkipIllustration([slot(0, 'failed', 2), slot(1, 'generating'), slot(2, 'pending')], 0),
    ).toBe(true)
  })

  it('最后一张未决且没有任何 ready 时不显示跳过', () => {
    expect(canSkipIllustration([slot(0, 'failed', 2), slot(1, 'skipped')], 0)).toBe(false)
  })

  it('已是 ready / skipped 的场景不显示跳过', () => {
    expect(canSkipIllustration([slot(0, 'ready', 2), slot(1, 'pending')], 0)).toBe(false)
    expect(canSkipIllustration([slot(0, 'skipped', 2), slot(1, 'ready')], 0)).toBe(false)
  })
})

describe('applyIllustrationEvent', () => {
  it('首个事件创建槽位，后续事件按 sceneIndex 排序', () => {
    let slots = applyIllustrationEvent([], {
      sceneIndex: 2,
      status: 'pending',
      attempt: 1,
    })
    slots = applyIllustrationEvent(slots, { sceneIndex: 0, status: 'generating', attempt: 1 })
    expect(slots).toEqual([
      { sceneIndex: 0, status: 'generating', attempt: 1 },
      { sceneIndex: 2, status: 'pending', attempt: 1 },
    ])
  })

  it('同一 sceneIndex 的后续事件覆盖状态、attempt 与消息', () => {
    const failed = applyIllustrationEvent([], {
      sceneIndex: 1,
      status: 'failed',
      attempt: 2,
      message: '网络错误',
    })
    expect(failed[0]?.message).toBe('网络错误')

    const retried = applyIllustrationEvent(failed, {
      sceneIndex: 1,
      status: 'generating',
      attempt: 2,
    })
    expect(retried).toEqual([{ sceneIndex: 1, status: 'generating', attempt: 2 }])
  })

  it('只数 skipped，不把 failed 当已跳过', () => {
    expect(
      countSkippedSlots([
        slot(0, 'ready'),
        slot(1, 'skipped', 2),
        slot(2, 'failed', 2),
        slot(3, 'skipped', 3),
      ]),
    ).toBe(2)
  })
})

describe('failureStageLabel', () => {
  it('三个阶段显示中文名', () => {
    expect(failureStageLabel('text')).toBe('文本')
    expect(failureStageLabel('validation')).toBe('校验')
    expect(failureStageLabel('illustration')).toBe('插图')
  })
})

describe('describeMissingSettings', () => {
  it('把服务端 details.missing 的键名翻成中文选项名', () => {
    expect(
      describeMissingSettings({
        missing: ['text.baseUrl', 'text.model', 'text.apiKey', 'image.dashscopeApiKey'],
      }),
    ).toEqual(['文本接口 Base URL', '模型名', '文本接口密钥', '图像密钥'])
  })

  it('忽略未知键与非数组 details', () => {
    expect(describeMissingSettings({ missing: ['unknown.key'] })).toEqual([])
    expect(describeMissingSettings(undefined)).toEqual([])
    expect(describeMissingSettings('text.baseUrl')).toEqual([])
  })
})

describe('safeServiceMessage', () => {
  it('正常中文消息原样显示', () => {
    expect(safeServiceMessage('鉴权失败')).toBe('鉴权失败')
  })

  it('空消息回落到通用中文提示', () => {
    expect(safeServiceMessage('   ')).toContain('重试')
  })

  it('疑似堆栈、绝对路径或密钥的消息不外露', () => {
    const leaked = 'Error: failed\n    at run (/Users/guanyifeng/app/node_modules/x.js:1:1)'
    expect(safeServiceMessage(leaked)).not.toContain('/Users/')
    expect(safeServiceMessage(leaked)).not.toContain('node_modules')
    expect(safeServiceMessage('sk-abcdefgh12345678')).not.toContain('sk-')
  })
})

describe('ageBandLabel / AGE_BAND_OPTIONS', () => {
  it('只提供三个新年龄带，不提供旧 8–10', () => {
    expect(AGE_BAND_OPTIONS).toEqual([
      { value: '6-7', label: '6–7 岁' },
      { value: '8-9', label: '8–9 岁' },
      { value: '10-12', label: '10–12 岁' },
    ])
  })

  it('四种年龄带值都能显示中文标签', () => {
    expect(ageBandLabel('6-7')).toBe('6–7 岁')
    expect(ageBandLabel('8-9')).toBe('8–9 岁')
    expect(ageBandLabel('10-12')).toBe('10–12 岁')
    expect(ageBandLabel('8-10')).toBe('8–10 岁')
  })
})

describe('previewMetaText / skippedSlotsNote', () => {
  it('元信息包含年龄带、主辅标签、字数与本机日期', () => {
    const createdAt = new Date(2026, 11, 3, 12, 0, 0).toISOString()
    expect(
      previewMetaText({
        ageBand: '6-7',
        mainTag: '勇气',
        subTags: ['成长', '亲情'],
        wordCount: 520,
        createdAt,
      }),
    ).toBe('6–7 岁 · 勇气 · 成长 · 亲情 · 520 字 · 2026-12-03')
  })

  it('有跳过场景才产生标注文案', () => {
    expect(skippedSlotsNote(2)).toBe('2 张插图连续失败已跳过')
    expect(skippedSlotsNote(0)).toBeNull()
  })
})
