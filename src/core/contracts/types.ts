import type { ServiceError } from './errors'
import type { ThemeTagName } from '../rules/tags'

/**
 * 领域与 IPC 载荷类型。命名与形状逐项对齐 spec §2、§3.2、§6.2、§6.3；
 * 后续实现票不得擅自改签名。
 */

/**
 * 新生成只允许 `6-7` / `8-9` / `10-12`；`8-10` 是 v1.0 旧值，
 * 只作导入/阅读/打印/导出的只读支持（spec §1）。
 */
export type AgeBand = '6-7' | '8-9' | '10-12' | '8-10'
export type GenerationMode = 'surprise' | 'inspiration'
/** 随机惊喜的主角类型（spec §3）：只过滤角色子池，不改变主题方向与年龄带。 */
export type ProtagonistType = 'any' | 'human' | 'animal'
export type GenerationPhase = 'generating' | 'validating' | 'rewriting' | 'illustrating'
export type IllustrationStatus = 'pending' | 'generating' | 'ready' | 'failed' | 'skipped'
export type FailureStage = 'text' | 'validation' | 'illustration'
/** 生成失败的结构化归类（spec §5）：失败屏据此显示中文标签，不再一律「网络错误」。 */
export type FailureReason =
  'timeout' | 'network' | 'auth' | 'rate_limit' | 'validation' | 'illustration' | 'internal'

/**
 * 恢复入口的只读快照（spec §1）：进行中与失败会话都返回，
 * 不携带配置、密钥、提示词、种子或插图状态。
 */
export interface ActiveGenerationView {
  generationId: string
  phase: GenerationPhase | 'failed'
  /** 仅 `phase='failed'` 时出现，标注失败发生在哪个阶段。 */
  failureStage?: FailureStage
}
export type ReaderFontSize = 's' | 'm' | 'l'
export type ImageModel = 'wan2.7-image'
export type ImageExtension = 'png' | 'jpg' | 'webp'
export type SecretStorageStatus = 'available' | 'unavailable'
export type SecretWarning = 'unreadable'

export interface CreativeSeed {
  mainTag: string
  character: string
  scene: string
  object: string
}

export interface SelfCheckScores {
  ageFit: number
  aftertaste: number
  childlikeLanguage: number
  structure: number
}

export interface SelfCheck {
  scores: SelfCheckScores
  weakest: string
  resemblance: string
  adaptationNote: string
}

export interface GenerateInput {
  ageBand: AgeBand
  mode: GenerationMode
  /** inspiration 模式必填，trim 后 1–100 字；surprise 模式忽略。 */
  inspiration?: string
  /**
   * 随机惊喜的主题方向：去重后 1–3 个合法主题标签；空数组视为无方向。
   * 仅 surprise 生效，灵感模式忽略（spec §1、§3）。
   */
  preferredTags?: ThemeTagName[]
  /**
   * 随机惊喜的主角类型，默认 `any`；只过滤角色子池。
   * 仅 surprise 生效，灵感模式忽略；不落库（spec §1、§3）。
   */
  protagonistType?: ProtagonistType
  /** 默认 false；true 时使用换一篇模板与避免清单。 */
  regenerate?: boolean
}

export interface StorySummary {
  id: string
  title: string
  mainTag: string
  subTags: string[]
  wordCount: number
  createdAt: string
  coverUrl: string
}

export interface StoryImage {
  sceneIndex: number
  afterParagraph: number
  url: string
}

export interface StoryDetail extends Omit<StorySummary, 'coverUrl'> {
  ageBand: AgeBand
  mode: GenerationMode
  inspiration: string | null
  paragraphs: string[]
  images: StoryImage[]
}

export interface PrintMeta {
  ageBand: AgeBand
  tags: string[]
  wordCount: number
  createdAt: string
}

export type PrintBlock =
  | { kind: 'paragraph'; paragraphIndex: number; text: string }
  | { kind: 'illustration'; sceneIndex: number; afterParagraph: number; url: string }

export interface PrintDocument {
  title: string
  meta: PrintMeta
  includePinyin: boolean
  blocks: PrintBlock[]
}

/** spec §3.2 main → renderer 单向事件。 */
export type GenerationEvent =
  | { type: 'state'; generationId: string; phase: GenerationPhase }
  | {
      type: 'illustration'
      generationId: string
      sceneIndex: number
      status: IllustrationStatus
      attempt: number
      message?: string
    }
  | { type: 'done'; generationId: string; story: StorySummary }
  | {
      type: 'failed'
      generationId: string
      stage: FailureStage
      /** 从错误码/状态/细节统一映射的结构化原因（spec §5）。 */
      reason: FailureReason
      /** 从本次运行起点（生成或重试开始）到失败时刻的毫秒数。 */
      elapsedMs: number
      error: ServiceError
      canRetry: true
    }
  | { type: 'cancelled'; generationId: string }

export interface TestResult {
  ok: boolean
  latencyMs: number
  message?: string
}

export interface SecretKeyView {
  configured: boolean
  hint: string
  warning?: SecretWarning
}

export interface TextSettingsView {
  baseUrl: string
  model: string
  key: SecretKeyView
}

export interface ImageSettingsView {
  model: ImageModel
  key: SecretKeyView
}

export interface ReaderSettingsView {
  fontSize: ReaderFontSize
  nightMode: boolean
  pinyinVisible: boolean
}

export interface SettingsView {
  text: TextSettingsView
  image: ImageSettingsView
  reader: ReaderSettingsView
  secretStorage: SecretStorageStatus
}

/** 密钥字段：`null` 清除、省略保持、字符串整体覆盖；未知键 → E_INVALID_INPUT。 */
export interface SettingsPatch {
  text?: {
    baseUrl?: string
    model?: string
    apiKey?: string | null
  }
  image?: {
    apiKey?: string | null
  }
  reader?: {
    fontSize?: ReaderFontSize
    nightMode?: boolean
    pinyinVisible?: boolean
  }
}

export interface TextTestInput {
  baseUrl?: string
  model?: string
  apiKey?: string
}

export interface ImageTestInput {
  apiKey?: string
  acknowledgeCost: true
}

export interface LibraryExportSummary {
  storyCount: number
  illustrationCount: number
}

export interface LibraryImportSummary {
  imported: number
  skipped: number
  failed: number
  warnings: string[]
}

export type LibraryExportResult =
  { status: 'cancelled' } | ({ status: 'done'; filePath: string } & LibraryExportSummary)

export type LibraryImportResult =
  { status: 'cancelled' } | ({ status: 'done' } & LibraryImportSummary)

export type PrintMode = 'system' | 'pdf'

export interface PrintRunInput {
  mode: PrintMode
  /** 仅 pdf 模式使用；文件名由渲染层给出，路径由 main 的保存框决定。 */
  suggestedFileName?: string
}

export type PrintRunResult = { status: 'cancelled' } | { status: 'done'; filePath?: string }

export interface GenerationIdInput {
  generationId: string
}

export interface IllustrationCommandInput {
  generationId: string
  sceneIndex: number
}

export interface StoryListInput {
  tag?: string
}

export interface StoryIdInput {
  storyId: string
}

export interface BuildPrintDocumentInput {
  storyId: string
  includePinyin: boolean
}

/** 故事库持久化形态（§2.1）；只在 repository/导出包内部流转，不整体进 IPC 详情。 */
export interface StoryRecord {
  id: string
  /** ISO 8601 UTC，成品完成时刻；书架排序键。 */
  createdAt: string
  ageBand: AgeBand
  mode: GenerationMode
  inspiration: string | null
  seed: CreativeSeed | null
  title: string
  oneLiner: string
  paragraphs: string[]
  visualAnchor: string
  mainTag: string
  subTags: string[]
  endingForm: string
  /** 按 CJK 汉字计数。 */
  wordCount: number
  /**
   * 随机惊喜的主题方向；无方向或灵感模式为 null。持久化/导入侧不强制
   * 25 标签枚举，保证向前兼容（spec §4）。
   */
  preferredTags: string[] | null
  textModel: string
  imageModel: string
  promptVersion: string
  selfCheck: SelfCheck
}

export interface StoryIllustration {
  storyId: string
  sceneIndex: number
  afterParagraph: number
  description: string
  /** 相对文件名（如 `0.png`），不含路径。 */
  fileName: string
}

export interface StoryRecordWithIllustrations {
  story: StoryRecord
  illustrations: StoryIllustration[]
}

/** 换一篇避免清单条目（§4.8）。 */
export interface StoryDigest {
  title: string
  oneLiner: string
  mainTag: string
  endingForm: string
}
