import type { AgeBand } from '../contracts/types'

/**
 * 四档年龄带参数（spec §2 参数表、v1.1 提示词文档【三、年龄带参数】）。
 *
 * 三个新带用于生成；`'8-10'` 只作旧值读取/展示/导入，保留 v1.0 原参数，
 * 新生成不可选。硬边界放在每带 `wordCount` 内，`validateStory` 按当前
 * 年龄带读取；句长与用字圈层仅作软提示（14 号票决定 5）。
 */
export interface AgeBandParameters {
  readonly ageBand: AgeBand
  readonly label: string
  readonly wordCount: {
    readonly targetMin: number
    readonly targetMax: number
    readonly hardMin: number
    readonly hardMax: number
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

export const AGE_BANDS = deepFreeze({
  '6-7': {
    ageBand: '6-7',
    label: '6–7 岁',
    wordCount: { targetMin: 350, targetMax: 550, hardMin: 300, hardMax: 600 },
    sentence: { averageMin: 8, averageMax: 12, maxLength: 20 },
    structure: '三段式为主',
    reversal: '事实反转（误会、影子、巧合）',
    fear: '可命名、可解释、可解除',
    vocabulary: { commonChars: 1600, coveragePercent: 90 },
    humor: ['动作错位', '夸张', '重复变奏'],
  },
  '8-9': {
    ageBand: '8-9',
    label: '8–9 岁',
    wordCount: { targetMin: 400, targetMax: 600, hardMin: 300, hardMax: 650 },
    sentence: { averageMin: 12, averageMax: 17, maxLength: 25 },
    structure: '三段式为主 + 六拍简化',
    reversal: '事实反转 + 单层认知反转',
    fear: '一次社交性痛苦，必须被看见并由主角解决',
    vocabulary: { commonChars: 1600, coveragePercent: 92 },
    humor: ['动作错位', '夸张', '重复变奏', '简单谐音/谜语', '明知故问'],
  },
  '10-12': {
    ageBand: '10-12',
    label: '10–12 岁',
    wordCount: { targetMin: 600, targetMax: 850, hardMin: 500, hardMax: 900 },
    sentence: { averageMin: 15, averageMax: 20, maxLength: 30 },
    structure: '六拍完整 + 三段式可选',
    reversal: '认知反转、善意谎言、双线对比',
    fear: '复杂社会性冲突，双视角、被看见、不靠成人裁决',
    vocabulary: { commonChars: 2500, coveragePercent: 95 },
    humor: ['双关', '谐音', '有线索的反讽', '明知故问', '自嘲', '荒诞'],
  },
  '8-10': {
    ageBand: '8-10',
    label: '8–10 岁',
    wordCount: { targetMin: 500, targetMax: 750, hardMin: 300, hardMax: 800 },
    sentence: { averageMin: 12, averageMax: 18, maxLength: 28 },
    structure: '三段式 + 可回看反转',
    reversal: '认知反转、善意谎言',
    fear: '可写社交性痛苦，但必须有一次「被看见」',
    vocabulary: { commonChars: 2500, coveragePercent: 95 },
    humor: ['双关', '谐音', '反讽', '明知故问'],
  },
} as const satisfies Record<AgeBand, AgeBandParameters>)
