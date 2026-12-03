import type { AgeBand, CreativeSeed, GenerationMode } from '../contracts/types'
import { formatAvoidList, type AvoidListEntry } from './avoid-list'
import { renderRetryBlock, type ValidationIssue } from './retry'

/**
 * 五种用户消息模板的渲染输入（06 §3；spec §4.1）。
 *
 * `ageBand` 是模板首行的一部分；`inspiration` 由调用方 trim 并保证 1–100 字。
 * 各模式只读取自己需要的字段，误传的灵感/种子/清单不会泄漏到另一模式。
 */
export interface RenderUserMessageInput {
  readonly ageBand: AgeBand
  readonly mode: GenerationMode
  readonly inspiration?: string
  readonly regenerate?: boolean
  readonly seed?: CreativeSeed
  readonly avoidList?: readonly AvoidListEntry[]
  readonly diagnosis?: readonly ValidationIssue[]
  /** 仅 JSON 解析失败重试时提供。 */
  readonly rawOutputExcerpt?: string
}

const AGE_BAND_LABEL: Record<AgeBand, string> = {
  '6-7': '6–7 岁',
  '8-9': '8–9 岁',
  '10-12': '10–12 岁',
  '8-10': '8–10 岁',
}

const SURPRISE_TAIL = '请按创作宪法写一篇原创故事。只输出 JSON，不要输出代码围栏。'
const REGENERATE_TAIL = '请写一篇明显不同的新故事。只输出 JSON，不要输出代码围栏。'
const INSPIRATION_TAIL =
  '请围绕灵感写一篇原创故事。若灵感与适龄红线冲突，按红线降级改写并在 adaptation_note 说明；若灵感提到经典故事名，不复述原文，提炼其主题另写原创。标签按成品实际内容打。只输出 JSON，不要输出代码围栏。'
const REGENERATE_INSPIRATION_REQUIREMENT =
  '要求：保留灵感主题与年龄带，但必须更换主角类型、场景、切入角度中的至少两项，并给出不同结局。'

/** 06 §3 五种模板的统一入口；有诊断时在原用户消息后追加 06 §3.5 重试块。 */
export function renderUserMessage(input: RenderUserMessageInput): string {
  const base = renderBaseMessage(input)

  if (input.diagnosis && input.diagnosis.length > 0) {
    const retryBlock = renderRetryBlock({
      diagnosis: input.diagnosis,
      rawOutputExcerpt: input.rawOutputExcerpt,
    })
    return `${base}\n\n${retryBlock}`
  }

  return base
}

function renderBaseMessage(input: RenderUserMessageInput): string {
  if (input.mode === 'surprise') {
    const seed = requireSeed(input.seed)
    const lines = [
      `年龄带：${AGE_BAND_LABEL[input.ageBand]}`,
      input.regenerate ? '模式：换一篇（随机惊喜）' : '模式：随机惊喜',
      '创作种子（必须使用）：',
      `- 主标签：${seed.mainTag}`,
      `- 角色：${seed.character}`,
      `- 场景：${seed.scene}`,
      `- 物件：${seed.object}`,
    ]

    if (input.regenerate) {
      lines.push(...renderAvoidListSection(input.avoidList, 'surprise'))
      lines.push(REGENERATE_TAIL)
    } else {
      lines.push(SURPRISE_TAIL)
    }

    return lines.join('\n')
  }

  const inspiration = requireInspiration(input.inspiration)

  if (!input.regenerate) {
    return [
      `年龄带：${AGE_BAND_LABEL[input.ageBand]}`,
      '模式：灵感',
      `灵感（原文）：${inspiration}`,
      INSPIRATION_TAIL,
    ].join('\n')
  }

  return [
    `年龄带：${AGE_BAND_LABEL[input.ageBand]}`,
    '模式：换一篇（同一灵感）',
    `灵感（原文）：${inspiration}`,
    REGENERATE_INSPIRATION_REQUIREMENT,
    ...renderAvoidListSection(input.avoidList, 'inspiration'),
    REGENERATE_TAIL,
  ].join('\n')
}

function renderAvoidListSection(
  entries: readonly AvoidListEntry[] | undefined,
  mode: GenerationMode,
): string[] {
  const body = formatAvoidList(entries ?? [])
  if (!body) {
    return []
  }

  const header =
    mode === 'surprise'
      ? '避免清单（最近 5 篇；不得复用其标题、主角设定、核心冲突与结局走向；主标签不得与最近一篇相同；ending_form 不得与最近一篇相同）：'
      : '避免清单（最近 5 篇；不得复用其标题、主角设定、核心冲突与结局走向；主标签不得与最近一篇相同，除非灵感明确指定；ending_form 不得与最近一篇相同）：'

  return [header, ...body.split('\n')]
}

function requireSeed(seed: CreativeSeed | undefined): CreativeSeed {
  if (!seed) {
    throw new RangeError('随机惊喜模式需要创作种子')
  }
  return seed
}

function requireInspiration(inspiration: string | undefined): string {
  if (inspiration === undefined || inspiration.trim().length === 0) {
    throw new RangeError('灵感模式需要灵感原文')
  }
  return inspiration
}
