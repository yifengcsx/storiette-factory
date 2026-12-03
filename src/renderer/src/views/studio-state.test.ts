import { describe, expect, it } from 'vitest'
import type { IllustrationStatus } from '@core/contracts'
import {
  AGE_BAND_OPTIONS,
  ageBandLabel,
  applyIllustrationEvent,
  canCreateFromInspiration,
  canSkipIllustration,
  canStartCreation,
  countSkippedSlots,
  describeMissingSettings,
  failureReasonLabel,
  failureStageLabel,
  formatElapsed,
  generationSummaryText,
  illustrationProgress,
  illustrationProgressText,
  inspirationLength,
  isSlowTextWait,
  MAX_PREFERRED_TAGS,
  preferredTagsCountLabel,
  PROTAGONIST_TYPE_DEFAULT,
  PROTAGONIST_TYPE_OPTIONS,
  protagonistTypeLabel,
  RECOVERED_GENERATING_SUMMARY,
  recoveryBanner,
  phaseLabel,
  previewMetaText,
  safeServiceMessage,
  skippedSlotsNote,
  slotElapsedMs,
  togglePreferredTag,
  waitObjectLabel,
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

describe('失败原因标签（v1.1 票 12）', () => {
  it('七种原因各有明确中文标签', () => {
    expect(failureReasonLabel('timeout')).toBe('等待超时')
    expect(failureReasonLabel('network')).toBe('网络异常')
    expect(failureReasonLabel('auth')).toBe('鉴权失败')
    expect(failureReasonLabel('rate_limit')).toBe('请求过多')
    expect(failureReasonLabel('validation')).toBe('校验未通过')
    expect(failureReasonLabel('illustration')).toBe('插图未完成')
    expect(failureReasonLabel('internal')).toBe('其他问题')
  })
})

describe('formatElapsed', () => {
  it('不足 1 分钟只显示秒，超过 1 分钟显示分与秒', () => {
    expect(formatElapsed(0)).toBe('0 秒')
    expect(formatElapsed(999)).toBe('0 秒')
    expect(formatElapsed(12_000)).toBe('12 秒')
    expect(formatElapsed(59_999)).toBe('59 秒')
    expect(formatElapsed(60_000)).toBe('1 分 0 秒')
    expect(formatElapsed(61_500)).toBe('1 分 1 秒')
  })

  it('负数按 0 处理，避免时钟回拨显示负值', () => {
    expect(formatElapsed(-5_000)).toBe('0 秒')
  })
})

describe('等待对象与 60 秒安抚', () => {
  it('generating 等文本接口；validating/rewriting 等校验；illustrating 等插图', () => {
    expect(waitObjectLabel('generating')).toBe('正在等待文本接口')
    expect(waitObjectLabel('validating')).toBe('正在校验故事')
    expect(waitObjectLabel('rewriting')).toBe('正在校验故事')
    expect(waitObjectLabel('illustrating')).toBe('正在生成插图')
  })

  it('文本等待满 60 秒才显示安抚；插图阶段不显示', () => {
    expect(isSlowTextWait('generating', 59_999)).toBe(false)
    expect(isSlowTextWait('generating', 60_000)).toBe(true)
    expect(isSlowTextWait('validating', 60_000)).toBe(true)
    expect(isSlowTextWait('illustrating', 120_000)).toBe(false)
  })
})

describe('生成中摘要', () => {
  it('随机惊喜显示年龄带＋模式，不再写「由模型自选题材」', () => {
    expect(generationSummaryText({ ageBand: '6-7', mode: 'surprise' })).toBe('6–7 岁 · 随机惊喜')
    expect(generationSummaryText({ ageBand: '6-7', mode: 'surprise' })).not.toContain(
      '由模型自选题材',
    )
  })

  it('灵感模式附灵感原文', () => {
    expect(
      generationSummaryText({ ageBand: '8-10', mode: 'inspiration', inspiration: '一条红围巾' }),
    ).toBe('8–10 岁 · 灵感：一条红围巾')
  })

  it('随机惊喜在非默认选择时附方向与主角类型（spec §5）', () => {
    expect(
      generationSummaryText({
        ageBand: '6-7',
        mode: 'surprise',
        preferredTags: ['勇气', '好奇心'],
      }),
    ).toBe('6–7 岁 · 随机惊喜 · 方向：勇气、好奇心')

    expect(
      generationSummaryText({
        ageBand: '8-9',
        mode: 'surprise',
        preferredTags: ['勇气', '好奇心'],
        protagonistType: 'human',
      }),
    ).toBe('8–9 岁 · 随机惊喜 · 方向：勇气、好奇心 · 主角：人类')

    expect(
      generationSummaryText({ ageBand: '10-12', mode: 'surprise', protagonistType: 'animal' }),
    ).toBe('10–12 岁 · 随机惊喜 · 主角：动物')
  })

  it('默认（无方向、any）不追加方向与主角', () => {
    expect(
      generationSummaryText({
        ageBand: '6-7',
        mode: 'surprise',
        preferredTags: [],
        protagonistType: 'any',
      }),
    ).toBe('6–7 岁 · 随机惊喜')
  })

  it('灵感模式不受方向与主角类型影响', () => {
    expect(
      generationSummaryText({
        ageBand: '8-10',
        mode: 'inspiration',
        inspiration: '一条红围巾',
        preferredTags: ['勇气'],
        protagonistType: 'human',
      }),
    ).toBe('8–10 岁 · 灵感：一条红围巾')
  })
})

describe('随机惊喜主角类型选项（spec §3）', () => {
  it('三选：不限/人类/动物，默认不限', () => {
    expect(PROTAGONIST_TYPE_OPTIONS).toEqual([
      { value: 'any', label: '不限' },
      { value: 'human', label: '人类' },
      { value: 'animal', label: '动物' },
    ])
    expect(PROTAGONIST_TYPE_DEFAULT).toBe('any')
  })

  it('主角类型标签用于摘要与界面', () => {
    expect(protagonistTypeLabel('any')).toBe('不限')
    expect(protagonistTypeLabel('human')).toBe('人类')
    expect(protagonistTypeLabel('animal')).toBe('动物')
  })
})

describe('插图槽位进度与本地计时（v1.1 票 12）', () => {
  it('按 ready 计数，skipped 单独统计，总数含全部槽位', () => {
    const slots: IllustrationSlot[] = [
      slot(0, 'ready', 1),
      slot(1, 'skipped', 2),
      slot(2, 'generating', 1),
    ]
    expect(illustrationProgress(slots)).toEqual({ ready: 1, total: 3, skipped: 1 })
    expect(illustrationProgressText(slots)).toBe('已完成 1/3 张')
  })

  it('generating 记录本次起点；ready/failed/skipped 冻结本次用时', () => {
    let slots = applyIllustrationEvent([], { sceneIndex: 0, status: 'pending', attempt: 0 }, 1_000)
    expect(slots[0]).toEqual({ sceneIndex: 0, status: 'pending', attempt: 0 })

    slots = applyIllustrationEvent(
      slots,
      { sceneIndex: 0, status: 'generating', attempt: 1 },
      2_000,
    )
    expect(slots[0]).toMatchObject({ status: 'generating', startedAt: 2_000 })

    slots = applyIllustrationEvent(slots, { sceneIndex: 0, status: 'failed', attempt: 1 }, 5_500)
    expect(slots[0]).toMatchObject({ status: 'failed', elapsedMs: 3_500 })
    expect(slots[0]?.startedAt).toBeUndefined()

    // 单张重试：新的 generating 事件重置本次起点，旧用时不再保留。
    slots = applyIllustrationEvent(
      slots,
      { sceneIndex: 0, status: 'generating', attempt: 2 },
      9_000,
    )
    expect(slots[0]).toMatchObject({ status: 'generating', startedAt: 9_000 })
    expect(slots[0]?.elapsedMs).toBeUndefined()

    slots = applyIllustrationEvent(slots, { sceneIndex: 0, status: 'failed', attempt: 2 }, 11_000)
    expect(slots[0]).toMatchObject({ status: 'failed', elapsedMs: 2_000 })

    slots = applyIllustrationEvent(slots, { sceneIndex: 0, status: 'skipped', attempt: 2 }, 12_000)
    expect(slots[0]).toMatchObject({ status: 'skipped', elapsedMs: 2_000 })
  })

  it('slotElapsedMs：generating 实时推进，终态返回冻结值，pending 为 null', () => {
    const generating: IllustrationSlot = {
      sceneIndex: 0,
      status: 'generating',
      attempt: 1,
      startedAt: 1_000,
    }
    expect(slotElapsedMs(generating, 6_000)).toBe(5_000)

    const ready: IllustrationSlot = { sceneIndex: 0, status: 'ready', attempt: 1, elapsedMs: 3_500 }
    expect(slotElapsedMs(ready, 99_000)).toBe(3_500)

    const pending: IllustrationSlot = { sceneIndex: 0, status: 'pending', attempt: 0 }
    expect(slotElapsedMs(pending, 99_000)).toBeNull()
  })
})

describe('恢复入口（spec §5：窗口重载后的横幅与摘要）', () => {
  it('恢复的进行中会话不编造年龄带/方向，摘要固定为「上次的创作仍在进行」', () => {
    expect(generationSummaryText({ recovered: true })).toBe(RECOVERED_GENERATING_SUMMARY)
    expect(RECOVERED_GENERATING_SUMMARY).toBe('上次的创作仍在进行')
  })

  it('进行中会话：四个阶段都给出「继续等待/取消」横幅与当前阶段', () => {
    const phases = ['generating', 'validating', 'rewriting', 'illustrating'] as const
    for (const phase of phases) {
      const view = recoveryBanner({ generationId: 'gen-1', phase })
      expect(view).toEqual({
        kind: 'running',
        generationId: 'gen-1',
        title: '上次的创作还在进行',
        detail: `当前阶段：${phaseLabel(phase)}`,
        primaryLabel: '继续等待',
        cancelLabel: '取消',
      })
    }
  })

  it('失败会话：给出「重试/取消」横幅，有 failureStage 时标注阶段', () => {
    expect(
      recoveryBanner({ generationId: 'gen-2', phase: 'failed', failureStage: 'illustration' }),
    ).toEqual({
      kind: 'failed',
      generationId: 'gen-2',
      title: '上次生成未完成',
      detail: '失败阶段：插图',
      primaryLabel: '重试',
      cancelLabel: '取消',
    })
    expect(recoveryBanner({ generationId: 'gen-3', phase: 'failed' })).toMatchObject({
      kind: 'failed',
      detail: '上次生成没有完成。',
    })
  })

  it('查询期间禁用开始创作；有未完成会话时禁用；查询失败按无会话处理', () => {
    expect(canStartCreation({ query: 'loading', hasUnfinishedSession: false })).toBe(false)
    expect(canStartCreation({ query: 'done', hasUnfinishedSession: false })).toBe(true)
    expect(canStartCreation({ query: 'done', hasUnfinishedSession: true })).toBe(false)
    expect(canStartCreation({ query: 'error', hasUnfinishedSession: false })).toBe(true)
  })
})

describe('preferredTags 方向选择（spec §3）', () => {
  it('点 chip 加入、点同一 chip 取消，顺序保持选择顺序', () => {
    expect(togglePreferredTag([], '勇气')).toEqual(['勇气'])
    expect(togglePreferredTag(['勇气'], '勇气')).toEqual([])
    expect(togglePreferredTag(['勇气'], '好奇心')).toEqual(['勇气', '好奇心'])
    expect(togglePreferredTag(['勇气', '好奇心'], '勇气')).toEqual(['好奇心'])
  })

  it('最多 3 个：已满时新增无效，已选中的仍可取消', () => {
    expect(togglePreferredTag(['勇气', '好奇心', '机智'], '分享')).toEqual([
      '勇气',
      '好奇心',
      '机智',
    ])
    expect(togglePreferredTag(['勇气', '好奇心', '机智'], '好奇心')).toEqual(['勇气', '机智'])
  })

  it('计数文案为「已选 n/3」', () => {
    expect(preferredTagsCountLabel([])).toBe('已选 0/3')
    expect(preferredTagsCountLabel(['勇气', '好奇心'])).toBe('已选 2/3')
    expect(MAX_PREFERRED_TAGS).toBe(3)
  })
})
