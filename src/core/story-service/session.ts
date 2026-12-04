import type { TempIllustration } from '../contracts/ports'
import { ERROR_CODES, serviceError } from '../contracts/errors'
import type { ServiceError } from '../contracts/errors'
import type {
  AgeBand,
  FailureStage,
  GenerationMode,
  GenerationPhase,
  IllustrationStatus,
  ProtagonistType,
  StoryDigest,
} from '../contracts/types'
import { parsePreferredTags, parseProtagonistType } from '../rules/generation-input'
import type { ThemeTagName } from '../rules/tags'
import type { Seed } from '../seed/types'
import type { RawStoryOutput, ValidationIssue } from '../validation/types'

/** `generate` 校验与 trim 之后的输入；会话只持有这个形状。 */
export interface NormalizedGenerateInput {
  ageBand: AgeBand
  mode: GenerationMode
  /** 灵感模式为 trim 后的原文；随机惊喜模式为 null。 */
  inspiration: string | null
  /**
   * 随机惊喜的主题方向（去重后 1–3 个）；未选或灵感模式为 null，
   * 不写入会话的灵感输入、也不落库到灵感故事（spec §1、§3）。
   */
  preferredTags: ThemeTagName[] | null
  /**
   * 随机惊喜的主角类型；缺省与灵感模式都为 `any`（spec §1、§3）。
   * 只过滤角色子池，不落库；实际结果由种子角色字符串审计。
   */
  protagonistType: ProtagonistType
  regenerate: boolean
}

/** 会话开始时从设置与密钥读取的快照；中途改设置不影响本次（spec §3）。 */
export interface StoryConfigSnapshot {
  text: {
    baseUrl: string
    model: string
    apiKey: string
  }
  image: {
    apiKey: string
  }
}

export interface SceneSlot {
  sceneIndex: number
  afterParagraph: number
  description: string
  status: IllustrationStatus
  /** 已发起的生成次数；首次为 1，手动重试 +1。 */
  attempt: number
  temp?: TempIllustration
  message?: string
  /** 内部：最后一次失败的结构化错误，仅用于整篇失败归因；不进事件。 */
  error?: ServiceError
}

export type SessionPhase = GenerationPhase | 'done' | 'failed' | 'cancelled'

/**
 * 内存生成会话（ADR-0001）。
 *
 * 已验文本、诊断与 ready 临时图都保留到重试或取消；只有 `done` 会写库。
 */
export interface GenerationSession {
  id: string
  input: NormalizedGenerateInput
  config: StoryConfigSnapshot
  /** 随机惊喜的种子；灵感模式为 null。重试不重抽。 */
  seed: Seed | null
  /** 换一篇避免清单（提示词形状）；`regenerate=false` 时为空。 */
  avoidList: StoryDigest[]
  phase: SessionPhase
  failureStage?: FailureStage
  /** 通过质量闸门的文本；插图重试直接复用。 */
  raw: RawStoryOutput | null
  /** 最后一次校验诊断，供 validation 重试与失败详情使用。 */
  issues: ValidationIssue[]
  /** 最近一次原始输出，仅在 JSON 解析失败重试时截取前 500 字。 */
  lastRawOutput: string | null
  scenes: SceneSlot[]
  /** 文本客户端调用次数；日志与测试口径。 */
  textCalls: number
  /** 会话创建时刻（毫秒），仅用于日志耗时；与本次运行起点一致。 */
  startedAt: number
  /**
   * 本次运行起点（毫秒，注入时钟）：首次生成创建会话时设定，
   * 每次 `retryGeneration` 开始时重置；单张插图重试/跳过不重置。
   * `failed.elapsedMs` 与 `story.failed` 都从这里起算（spec §5）。
   */
  runStartedAt: number
  controller: AbortController
  /** 在途的文本/插图任务；取消时先等它们停产再删临时目录。 */
  inFlight: Set<Promise<unknown>>
  saving: boolean
  saved: boolean
}

const ALLOWED_TRANSITIONS: Record<SessionPhase, readonly SessionPhase[]> = {
  generating: ['validating', 'failed', 'cancelled'],
  validating: ['rewriting', 'illustrating', 'failed', 'cancelled'],
  rewriting: ['illustrating', 'failed', 'cancelled'],
  illustrating: ['failed', 'done', 'cancelled'],
  failed: ['generating', 'illustrating', 'cancelled'],
  done: [],
  cancelled: [],
}

/** 新生成只允许三个新带；`'8-10'` 仅作旧值读取/导入/展示。 */
const GENERATION_AGE_BANDS: readonly AgeBand[] = ['6-7', '8-9', '10-12']
const MODES: readonly GenerationMode[] = ['surprise', 'inspiration']
export const INSPIRATION_MAX_LENGTH = 100

export interface CreateSessionInput {
  id: string
  input: NormalizedGenerateInput
  config: StoryConfigSnapshot
  seed: Seed | null
  avoidList: StoryDigest[]
  /** 注入时钟的当前毫秒；会话创建即本次运行起点。 */
  runStartedAt: number
}

export function createSession(params: CreateSessionInput): GenerationSession {
  return {
    id: params.id,
    input: params.input,
    config: params.config,
    seed: params.seed,
    avoidList: [...params.avoidList],
    phase: 'generating',
    raw: null,
    issues: [],
    lastRawOutput: null,
    scenes: [],
    textCalls: 0,
    startedAt: params.runStartedAt,
    runStartedAt: params.runStartedAt,
    controller: new AbortController(),
    inFlight: new Set(),
    saving: false,
    saved: false,
  }
}

/** 带迁移表的状态推进；同态重复设置视为无操作。 */
export function transition(session: GenerationSession, next: SessionPhase): void {
  if (session.phase === next) {
    return
  }
  if (!ALLOWED_TRANSITIONS[session.phase].includes(next)) {
    throw new Error(`非法状态迁移：${session.phase} → ${next}`)
  }
  session.phase = next
}

export function isTerminalPhase(phase: SessionPhase): boolean {
  return phase === 'done' || phase === 'cancelled'
}

/**
 * `generate` 的入参校验（spec §3.1）。
 *
 * 只在随机惊喜模式忽略灵感；灵感模式要求 trim 后 1–100 字（按 Unicode 码点）。
 */
export function normalizeGenerateInput(input: unknown): NormalizedGenerateInput {
  if (typeof input !== 'object' || input === null || Array.isArray(input)) {
    throw invalidInputError('生成参数必须是对象')
  }

  const record = input as Record<string, unknown>
  const ageBand = record['ageBand']
  if (typeof ageBand !== 'string' || !GENERATION_AGE_BANDS.includes(ageBand as AgeBand)) {
    throw invalidInputError('年龄带只能是 6-7、8-9 或 10-12')
  }

  const mode = record['mode']
  if (typeof mode !== 'string' || !MODES.includes(mode as GenerationMode)) {
    throw invalidInputError('模式只能是 surprise 或 inspiration')
  }

  const regenerate = record['regenerate']
  if (regenerate !== undefined && typeof regenerate !== 'boolean') {
    throw invalidInputError('regenerate 必须是布尔值')
  }

  let inspiration: string | null = null
  if (mode === 'inspiration') {
    const raw = record['inspiration']
    if (typeof raw !== 'string') {
      throw invalidInputError('灵感模式需要灵感原文')
    }
    const trimmed = raw.trim()
    if (trimmed.length === 0) {
      throw invalidInputError('灵感不能为空')
    }
    if (Array.from(trimmed).length > INSPIRATION_MAX_LENGTH) {
      throw invalidInputError(`灵感不能超过 ${INSPIRATION_MAX_LENGTH} 字`)
    }
    inspiration = trimmed
  }

  // 方向与主角类型先校验形状（两种模式都拒绝非法值），但只有随机惊喜写入会话。
  const preferredTags = parsePreferredTags(record['preferredTags'])
  const protagonistType = parseProtagonistType(record['protagonistType']) ?? 'any'

  return {
    ageBand: ageBand as AgeBand,
    mode: mode as GenerationMode,
    inspiration,
    preferredTags: mode === 'surprise' ? preferredTags : null,
    protagonistType: mode === 'surprise' ? protagonistType : 'any',
    regenerate: regenerate === true,
  }
}

function invalidInputError(message: string) {
  return serviceError(ERROR_CODES.invalidInput, message)
}
