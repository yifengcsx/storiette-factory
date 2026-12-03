import type {
  ActiveGenerationView,
  AgeBand,
  FailureReason,
  FailureStage,
  GenerationMode,
  GenerationPhase,
  IllustrationStatus,
  ProtagonistType,
} from '@core/contracts'
import { formatLocalDate } from '@core/contracts/dates'
import { MAX_PREFERRED_TAGS } from '@core/rules/generation-input'
import type { ThemeTagName } from '@core/rules/tags'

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

/** 生成中「在等什么」（spec §5）：文本等待与校验等待分开说明。 */
const WAIT_OBJECT_LABELS: Record<GenerationPhase, string> = {
  generating: '正在等待文本接口',
  validating: '正在校验故事',
  rewriting: '正在校验故事',
  illustrating: '正在生成插图',
}

export function waitObjectLabel(phase: GenerationPhase): string {
  return WAIT_OBJECT_LABELS[phase]
}

/** 文本等待超过 60 秒时安抚用户；插图阶段不适用（spec §5）。 */
export const SLOW_TEXT_WAIT_MS = 60_000
export const SLOW_TEXT_WAIT_MESSAGE = '响应较慢，仍在等待；可以继续等待或取消'

export function isSlowTextWait(phase: GenerationPhase, elapsedMs: number): boolean {
  return phase !== 'illustrating' && elapsedMs >= SLOW_TEXT_WAIT_MS
}

/** 毫秒 → 中文可读耗时（如 `42 秒`、`1 分 5 秒`）；负值按 0 处理。 */
export function formatElapsed(ms: number): string {
  const totalSeconds = Math.max(0, Math.floor(ms / 1000))
  if (totalSeconds < 60) {
    return `${totalSeconds} 秒`
  }
  const minutes = Math.floor(totalSeconds / 60)
  const seconds = totalSeconds % 60
  return `${minutes} 分 ${seconds} 秒`
}

/** 恢复的进行中会话没有输入快照：摘要固定，不编造年龄带与方向（spec §5）。 */
export const RECOVERED_GENERATING_SUMMARY = '上次的创作仍在进行'

export type GenerationSummaryInput =
  | { recovered: true }
  | {
      recovered?: false
      ageBand: AgeBand
      mode: GenerationMode
      inspiration?: string | null
      /** 随机惊喜的主题方向；非空时摘要附「方向：…」。 */
      preferredTags?: readonly ThemeTagName[]
      /** 随机惊喜的主角类型；非 any 时摘要附「主角：…」。 */
      protagonistType?: ProtagonistType
    }

/** 主角类型默认值：不限（spec §3）。 */
export const PROTAGONIST_TYPE_DEFAULT: ProtagonistType = 'any'

/** 随机惊喜区的三选「不限/人类/动物」；只在随机惊喜路径生效。 */
export const PROTAGONIST_TYPE_OPTIONS: readonly { value: ProtagonistType; label: string }[] = [
  { value: 'any', label: '不限' },
  { value: 'human', label: '人类' },
  { value: 'animal', label: '动物' },
]

const PROTAGONIST_TYPE_LABELS: Record<ProtagonistType, string> = {
  any: '不限',
  human: '人类',
  animal: '动物',
}

export function protagonistTypeLabel(type: ProtagonistType): string {
  return PROTAGONIST_TYPE_LABELS[type]
}

/**
 * 生成中摘要（spec §5）：年龄带＋模式；随机惊喜在非默认选择时附
 * 「方向：…」与「主角：人类/动物」；灵感模式只显示灵感原文。
 * 恢复的会话只说明仍在进行。
 */
export function generationSummaryText(input: GenerationSummaryInput): string {
  if (input.recovered === true) {
    return RECOVERED_GENERATING_SUMMARY
  }
  const band = ageBandLabel(input.ageBand)
  if (input.mode === 'surprise') {
    const parts = [band, '随机惊喜']
    const direction = input.preferredTags ?? []
    if (direction.length > 0) {
      parts.push(`方向：${direction.join('、')}`)
    }
    const protagonist = input.protagonistType ?? PROTAGONIST_TYPE_DEFAULT
    if (protagonist !== PROTAGONIST_TYPE_DEFAULT) {
      parts.push(`主角：${protagonistTypeLabel(protagonist)}`)
    }
    return parts.join(' · ')
  }
  const inspiration = input.inspiration?.trim() ?? ''
  return inspiration.length > 0 ? `${band} · 灵感：${inspiration}` : `${band} · 灵感创作`
}

/** spec §7.3：灵感 trim 后 ≤100 字；字数按 Unicode 码点计，与长度软提示口径一致。 */
export const INSPIRATION_MAX_CHARS = 100

/** 新生成只提供三个新年龄带；旧 8–10 只在阅读/打印/导入中显示。 */
export const AGE_BAND_OPTIONS: readonly { value: AgeBand; label: string }[] = [
  { value: '6-7', label: '6–7 岁' },
  { value: '8-9', label: '8–9 岁' },
  { value: '10-12', label: '10–12 岁' },
]

/** 随机惊喜主题方向上限：与 IPC / 服务层共用同一常量（spec §3）。 */
export { MAX_PREFERRED_TAGS }

/**
 * 点 chip 的纯状态转移：已选中则取消，未选中且未满 3 个则追加。
 * 保持选择顺序，返回新数组，不修改入参。
 */
export function togglePreferredTag(
  selected: readonly ThemeTagName[],
  tag: ThemeTagName,
): ThemeTagName[] {
  if (selected.includes(tag)) {
    return selected.filter((item) => item !== tag)
  }
  if (selected.length >= MAX_PREFERRED_TAGS) {
    return [...selected]
  }
  return [...selected, tag]
}

/** 「已选 n/3」计数文案。 */
export function preferredTagsCountLabel(selected: readonly ThemeTagName[]): string {
  return `已选 ${selected.length}/${MAX_PREFERRED_TAGS}`
}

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
  /** 渲染层本地计时：本次尝试的起点（毫秒）；仅 `generating` 持有。 */
  startedAt?: number
  /** 渲染层本地计时：ready/failed/skipped 时冻结的本次用时（毫秒）。 */
  elapsedMs?: number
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
 *
 * 传入 `now` 时同时维护本地计时：`generating` 记录本次起点（单张重试会重置），
 * ready/failed/skipped 冻结本次用时；不传 `now` 时保持纯状态语义。
 */
export function applyIllustrationEvent(
  slots: readonly IllustrationSlot[],
  payload: IllustrationEventPayload,
  now?: number,
): IllustrationSlot[] {
  const existing = slots.find((slot) => slot.sceneIndex === payload.sceneIndex)
  const next = slots.filter((slot) => slot.sceneIndex !== payload.sceneIndex)
  const updated: IllustrationSlot = {
    sceneIndex: payload.sceneIndex,
    status: payload.status,
    attempt: payload.attempt,
  }
  if (payload.message !== undefined) {
    updated.message = payload.message
  }
  if (now !== undefined) {
    if (payload.status === 'generating') {
      updated.startedAt = now
    } else if (
      payload.status === 'ready' ||
      payload.status === 'failed' ||
      payload.status === 'skipped'
    ) {
      if (existing?.startedAt !== undefined) {
        updated.elapsedMs = Math.max(0, now - existing.startedAt)
      } else if (existing?.elapsedMs !== undefined) {
        updated.elapsedMs = existing.elapsedMs
      }
    }
  }
  next.push(updated)
  return next.sort((left, right) => left.sceneIndex - right.sceneIndex)
}

/** 槽位当前应显示的本地用时：生成中实时推进，终态返回冻结值，排队中为 null。 */
export function slotElapsedMs(slot: IllustrationSlot, now: number): number | null {
  if (slot.status === 'generating' && slot.startedAt !== undefined) {
    return Math.max(0, now - slot.startedAt)
  }
  return slot.elapsedMs ?? null
}

export interface IllustrationProgress {
  ready: number
  total: number
  skipped: number
}

/** 顶部进度按 ready 计数；skipped 单独统计，不混入已完成。 */
export function illustrationProgress(slots: readonly IllustrationSlot[]): IllustrationProgress {
  return {
    ready: slots.filter((slot) => slot.status === 'ready').length,
    total: slots.length,
    skipped: slots.filter((slot) => slot.status === 'skipped').length,
  }
}

export function illustrationProgressText(slots: readonly IllustrationSlot[]): string {
  const progress = illustrationProgress(slots)
  return `已完成 ${progress.ready}/${progress.total} 张`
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

/** 失败原因中文标签（spec §5）：失败屏以标签为主，消息仍走脱敏。 */
const FAILURE_REASON_LABELS: Record<FailureReason, string> = {
  timeout: '等待超时',
  network: '网络异常',
  auth: '鉴权失败',
  rate_limit: '请求过多',
  validation: '校验未通过',
  illustration: '插图未完成',
  internal: '其他问题',
}

export function failureReasonLabel(reason: FailureReason): string {
  return FAILURE_REASON_LABELS[reason]
}

/** 恢复入口查询状态：挂载时查询一次；失败按无会话处理并允许重试（spec §5）。 */
export type RecoveryQueryState = 'loading' | 'done' | 'error'

export const RECOVERY_QUERY_FAILED_NOTICE =
  '未能确认上次的创作状态；可以重试查询，或直接开始新的创作。'
export const RECOVERY_QUERY_RETRY_LABEL = '重试查询'

export type RecoveryBannerView =
  | {
      kind: 'running'
      generationId: string
      title: '上次的创作还在进行'
      detail: string
      primaryLabel: '继续等待'
      cancelLabel: '取消'
    }
  | {
      kind: 'failed'
      generationId: string
      title: '上次生成未完成'
      detail: string
      primaryLabel: '重试'
      cancelLabel: '取消'
    }

/**
 * 恢复横幅判定（spec §5）：只读快照 → 横幅文案与动作。
 * 进行中给「继续等待/取消」，失败给「重试/取消」并用 failureStage 标注阶段。
 */
export function recoveryBanner(view: ActiveGenerationView): RecoveryBannerView {
  if (view.phase === 'failed') {
    return {
      kind: 'failed',
      generationId: view.generationId,
      title: '上次生成未完成',
      detail:
        view.failureStage === undefined
          ? '上次生成没有完成。'
          : `失败阶段：${failureStageLabel(view.failureStage)}`,
      primaryLabel: '重试',
      cancelLabel: '取消',
    }
  }
  return {
    kind: 'running',
    generationId: view.generationId,
    title: '上次的创作还在进行',
    detail: `当前阶段：${phaseLabel(view.phase)}`,
    primaryLabel: '继续等待',
    cancelLabel: '取消',
  }
}

/**
 * 「开始创作」与「随机惊喜」的可用性：查询期间禁用防竞态；
 * 有未完成会话时禁用；查询失败按无会话处理（spec §5）。
 */
export function canStartCreation(state: {
  query: RecoveryQueryState
  hasUnfinishedSession: boolean
}): boolean {
  if (state.query === 'loading') {
    return false
  }
  if (state.query === 'error') {
    return true
  }
  return !state.hasUnfinishedSession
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
