import type { AgeBand, FailureStage, GenerationPhase, IllustrationStatus } from '@core/contracts'
import { formatLocalDate } from '@core/contracts/dates'

/**
 * 创作台的可判定逻辑：阶段文案、灵感字数、插图槽位的跳过规则、
 * 错误文案与成品元信息。组件只负责渲染，行为由纯函数锁定。
 */

const PHASE_LABELS: Record<GenerationPhase, string> = {
  generating: '正在创作…',
  validating: '正在自检…',
  rewriting: '正在修改…',
  illustrating: '正在画插图…',
}

/** spec §3：`rewriting` 是 `validating` 的子状态，不新增顶层状态。 */
export function phaseLabel(phase: GenerationPhase): string {
  return PHASE_LABELS[phase]
}

/** spec §7.3：灵感 trim 后 ≤100 字；字数按 Unicode 码点计，与长度软提示口径一致。 */
export const INSPIRATION_MAX_CHARS = 100

/** 新生成只提供三个新年龄带；旧 8–10 只在阅读/打印/导入中显示。 */
export const AGE_BAND_OPTIONS: readonly { value: AgeBand; label: string }[] = [
  { value: '6-7', label: '6–7 岁' },
  { value: '8-9', label: '8–9 岁' },
  { value: '10-12', label: '10–12 岁' },
]

const AGE_BAND_LABELS: Record<AgeBand, string> = {
  '6-7': '6–7 岁',
  '8-9': '8–9 岁',
  '10-12': '10–12 岁',
  '8-10': '8–10 岁',
}

export const SLOT_STATUS_LABELS: Record<IllustrationStatus, string> = {
  pending: '排队中',
  generating: '生成中',
  ready: '已完成',
  failed: '失败',
  skipped: '已跳过',
}

export function inspirationLength(text: string): number {
  return Array.from(text.trim()).length
}

export function canCreateFromInspiration(text: string): boolean {
  const length = inspirationLength(text)
  return length > 0 && length <= INSPIRATION_MAX_CHARS
}

/** 单张插图槽位；由 `illustration` 事件按场景创建/更新。 */
export interface IllustrationSlot {
  sceneIndex: number
  status: IllustrationStatus
  attempt: number
  message?: string
}

export interface IllustrationEventPayload {
  sceneIndex: number
  status: IllustrationStatus
  attempt: number
  message?: string
}

/**
 * 按 `sceneIndex` upsert 槽位并保持场景顺序。调用方负责 generationId 过滤，
 * 组件内用 generationId + sceneIndex 双键，避免旧会话事件写进新会话。
 */
export function applyIllustrationEvent(
  slots: readonly IllustrationSlot[],
  payload: IllustrationEventPayload,
): IllustrationSlot[] {
  const next = slots.filter((slot) => slot.sceneIndex !== payload.sceneIndex)
  const updated: IllustrationSlot = {
    sceneIndex: payload.sceneIndex,
    status: payload.status,
    attempt: payload.attempt,
  }
  if (payload.message !== undefined) {
    updated.message = payload.message
  }
  next.push(updated)
  return next.sort((left, right) => left.sceneIndex - right.sceneIndex)
}

export function countSkippedSlots(slots: readonly IllustrationSlot[]): number {
  return slots.filter((slot) => slot.status === 'skipped').length
}

/**
 * 「跳过」是 UI 约束（spec §3.1）：服务端只看连续失败 ≥2。
 * 本地再拦一手——若这是最后一张未决场景且没有任何 ready，
 * 跳过会直接导致整篇失败，因此不展示。`skipped` 不计入 ready。
 */
export function canSkipIllustration(
  slots: readonly IllustrationSlot[],
  sceneIndex: number,
): boolean {
  const target = slots.find((slot) => slot.sceneIndex === sceneIndex)
  if (target === undefined || target.status !== 'failed' || target.attempt < 2) {
    return false
  }

  const unresolved = slots.filter((slot) => slot.status !== 'ready' && slot.status !== 'skipped')
  const readyCount = slots.filter((slot) => slot.status === 'ready').length
  return !(unresolved.length === 1 && readyCount === 0)
}

const FAILURE_STAGE_LABELS: Record<FailureStage, string> = {
  text: '文本',
  validation: '校验',
  illustration: '插图',
}

/** 失败态显示阶段（spec §7.3）：文本 / 校验 / 插图。 */
export function failureStageLabel(stage: FailureStage): string {
  return FAILURE_STAGE_LABELS[stage]
}

const MISSING_SETTING_LABELS: Record<string, string> = {
  'text.baseUrl': '文本接口 Base URL',
  'text.model': '模型名',
  'text.apiKey': '文本接口密钥',
  'image.dashscopeApiKey': '图像密钥',
}

/**
 * `E_CONFIG_MISSING.details.missing` → 中文配置项清单。
 * 只认已知键，未知键与畸形 details 一律忽略，避免把内部字段名带进界面。
 */
export function describeMissingSettings(details: unknown): string[] {
  if (typeof details !== 'object' || details === null) {
    return []
  }
  const missing = (details as { missing?: unknown }).missing
  if (!Array.isArray(missing)) {
    return []
  }
  const labels: string[] = []
  for (const key of missing) {
    if (typeof key !== 'string') {
      continue
    }
    const label = MISSING_SETTING_LABELS[key]
    if (label !== undefined && !labels.includes(label)) {
      labels.push(label)
    }
  }
  return labels
}

const GENERIC_ERROR_MESSAGE = '生成没有完成，请稍后重试。'

/** 堆栈、绝对路径、模块路径与常见密钥形状都不该出现在儿童向界面。 */
const LEAK_PATTERN =
  /(?:\n\s+at\s|node_modules|\/Users\/|\/home\/|\/private\/|[A-Za-z]:\\|sk-[A-Za-z0-9]{8,})/

/** 服务端消息已是中文；这里再兜底一次，绝不把堆栈/路径/密钥带进界面。 */
export function safeServiceMessage(message: string | undefined): string {
  if (message === undefined) {
    return GENERIC_ERROR_MESSAGE
  }
  const trimmed = message.trim()
  if (trimmed.length === 0 || LEAK_PATTERN.test(trimmed)) {
    return GENERIC_ERROR_MESSAGE
  }
  return trimmed
}

export function ageBandLabel(band: AgeBand): string {
  return AGE_BAND_LABELS[band]
}

/** 成品预览元信息：年龄带 · 主辅标签 · 字数 · 本机日期（spec §7.3）。 */
export function previewMetaText(detail: {
  ageBand: AgeBand
  mainTag: string
  subTags: readonly string[]
  wordCount: number
  createdAt: string
}): string {
  const tags = [detail.mainTag, ...detail.subTags].join(' · ')
  return `${ageBandLabel(detail.ageBand)} · ${tags} · ${detail.wordCount} 字 · ${formatLocalDate(
    new Date(detail.createdAt),
  )}`
}

/** 有插图被跳过时给出「N 张插图连续失败已跳过」；没有则返回 null。 */
export function skippedSlotsNote(count: number): string | null {
  return count > 0 ? `${count} 张插图连续失败已跳过` : null
}
