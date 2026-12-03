import type { AgeBand } from '../contracts/types'

/**
 * 两档年龄带参数（spec §4.5 表格、06 §2【三、年龄带参数】）。
 *
 * 只放数据，不放判定：硬边界中的字数在 `validation` 使用，句长与用字圈层
 * 仅作软提示（14 号票决定 5：不做硬边界之外的分龄硬校验）。
 */
export interface AgeBandParameters {
  readonly ageBand: AgeBand
  readonly label: string
  readonly wordCount: {
    readonly targetMin: number
    readonly targetMax: number
  }
  readonly sentence: {
    readonly averageMin: number
    readonly averageMax: number
    readonly maxLength: number
  }
  readonly structure: string
  readonly reversal: string
  readonly fear: string
  readonly vocabulary: {
    readonly commonChars: number
    readonly coveragePercent: number
  }
  readonly humor: readonly string[]
}

function deepFreeze<T>(value: T): T {
  if (typeof value === 'object' && value !== null) {
    for (const child of Object.values(value)) {
      deepFreeze(child)
    }
    Object.freeze(value)
  }
  return value
}

/** 两档共同的总字数硬边界（spec §4.5 末行）。 */
export const HARD_WORD_COUNT = Object.freeze({ min: 300, max: 800 })

export const AGE_BANDS = deepFreeze({
  '6-7': {
    ageBand: '6-7',
    label: '6–7 岁',
    wordCount: { targetMin: 350, targetMax: 550 },
    sentence: { averageMin: 8, averageMax: 12, maxLength: 20 },
    structure: '三段式为主',
    reversal: '事实反转（误会、影子、巧合）',
    fear: '可命名、可解释、可解除',
    vocabulary: { commonChars: 1600, coveragePercent: 90 },
    humor: ['动作错位', '夸张', '重复变奏'],
  },
  '8-10': {
    ageBand: '8-10',
    label: '8–10 岁',
    wordCount: { targetMin: 500, targetMax: 750 },
    sentence: { averageMin: 12, averageMax: 18, maxLength: 28 },
    structure: '三段式 + 可回看反转',
    reversal: '认知反转、善意谎言',
    fear: '可写社交性痛苦，但必须有一次「被看见」',
    vocabulary: { commonChars: 2500, coveragePercent: 95 },
    humor: ['双关', '谐音', '反讽', '明知故问'],
  },
} as const satisfies Record<AgeBand, AgeBandParameters>)
