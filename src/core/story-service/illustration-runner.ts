import type {
  GeneratedImage,
  IllustrationStore,
  ImageClient,
  ImageGenerationRequest,
  TempIllustration,
} from '../contracts/ports'
import { toServiceError } from '../contracts/errors'
import { failureReasonFor } from '../contracts/failure-reason'
import type { Logger } from '../logging/logger'
import type { RawStoryScene } from '../validation/types'
import type { GenerationEvents } from './events'
import type { GenerationSession, SceneSlot, SessionPhase } from './session'

/** 场景级重试凭据：同一场景的首次生成与手动重试共用，供客户端按场景隔离 URL。 */
export function sceneRetryKey(generationId: string, sceneIndex: number): string {
  return `${generationId}:${sceneIndex}`
}

/** spec §5.2 的固定风格模板；n=1、size=2048*1536 由客户端固定。 */
export function buildIllustrationPrompt(visualAnchor: string, description: string): string {
  return `儿童绘本水彩插画，水彩纸纹理与湿画法晕染，${visualAnchor}，${description}，中景，柔和自然光，低饱和暖色调，大量留白，画面干净，无文字，无水印`
}

/** `sceneIndex` 取数组下标（0 起）；`afterParagraph` 来自模型输出（1 起）。 */
export function createSceneSlots(scenes: readonly RawStoryScene[]): SceneSlot[] {
  return scenes.map((scene, sceneIndex) => ({
    sceneIndex,
    afterParagraph: scene.after_paragraph,
    description: scene.description,
    status: 'pending',
    attempt: 0,
  }))
}

/** 手动重试单张：仅 failed 场景；attempt 由 `runScene` 递增。 */
export function canRetryScene(scene: SceneSlot): boolean {
  return scene.status === 'failed'
}

/** 跳过单张：连续失败 2 次（首张 attempt=1，手动重试后=2）才允许；UI 额外约束最后一张。 */
export function canSkipScene(scene: SceneSlot): boolean {
  return scene.status === 'failed' && scene.attempt >= 2
}

export function allScenesDecided(scenes: readonly SceneSlot[]): boolean {
  return scenes.every((scene) => scene.status !== 'pending' && scene.status !== 'generating')
}

export type ReadySceneSlot = SceneSlot & { temp: TempIllustration }

export function readyScenes(scenes: readonly SceneSlot[]): ReadySceneSlot[] {
  return scenes
    .filter(
      (scene): scene is ReadySceneSlot => scene.status === 'ready' && scene.temp !== undefined,
    )
    .sort((left, right) => left.sceneIndex - right.sceneIndex)
}

export interface IllustrationContext {
  session: GenerationSession
  client: ImageClient
  store: IllustrationStore
  events: GenerationEvents
  logger: Logger
}

export interface RunSceneOptions {
  /** 仅手动重试：优先复用上次成功 URL 的下载，URL 失效再重新提交。 */
  retryDownload?: boolean
}

/**
 * 单张插图的完整尝试：生成 → 写临时文件 → ready/failed。
 *
 * 单张失败不抛异常、不自动重试；状态与事件由这里统一维护。取消时静默退出，
 * 由 `cancelGeneration` 负责发 `cancelled`。
 */
export async function runScene(
  context: IllustrationContext,
  scene: SceneSlot,
  options: RunSceneOptions = {},
): Promise<void> {
  const { session, events, logger } = context
  if (!isIllustrating(session) || scene.status === 'ready' || scene.status === 'skipped') {
    return
  }

  scene.attempt += 1
  scene.status = 'generating'
  scene.message = undefined
  scene.error = undefined
  emitIllustration(events, session.id, scene)

  const startedAt = Date.now()

  try {
    const prompt = buildIllustrationPrompt(session.raw?.visual_anchor ?? '', scene.description)
    const image = await generateImage(context, prompt, scene, options.retryDownload === true)
    const temp = await context.store.saveTemp({
      generationId: session.id,
      sceneIndex: scene.sceneIndex,
      bytes: image.bytes,
      ext: image.ext,
    })
    if (!isIllustrating(session)) {
      return
    }
    scene.temp = temp
    scene.status = 'ready'
    emitIllustration(events, session.id, scene)
    logger.info('story.illustration.ready', {
      generationId: session.id,
      sceneIndex: scene.sceneIndex,
      attempt: scene.attempt,
      elapsedMs: Date.now() - startedAt,
    })
  } catch (error) {
    if (isCancelled(session) || !isIllustrating(session) || session.controller.signal.aborted) {
      return
    }
    scene.temp = undefined
    scene.status = 'failed'
    scene.error = toServiceError(error)
    scene.message = scene.error.message
    emitIllustration(events, session.id, scene)
    logger.warn('story.illustration.failed', {
      generationId: session.id,
      sceneIndex: scene.sceneIndex,
      attempt: scene.attempt,
      elapsedMs: Date.now() - startedAt,
      reason: failureReasonFor('illustration', scene.error),
      code: scene.error.code,
      message: safeLogMessage(scene.error.message),
    })
  }
}

/** 日志消息二次脱敏：抹掉签名 URL、疑似密钥与换行；不记录提示词（spec §6）。 */
function safeLogMessage(message: string): string {
  return message
    .replace(/https?:\/\/\S+/gi, '[url]')
    .replace(/sk-[A-Za-z0-9_-]+/g, '[key]')
    .replace(/bearer\s+[^\s,;"']+/gi, '[key]')
    .replace(/\s+/g, ' ')
    .trim()
    .slice(0, 200)
}

async function generateImage(
  context: IllustrationContext,
  prompt: string,
  scene: SceneSlot,
  retryDownload: boolean,
): Promise<GeneratedImage> {
  const { session, client } = context
  const request: ImageGenerationRequest = {
    prompt,
    apiKey: session.config.image.apiKey,
    signal: session.controller.signal,
    retryKey: sceneRetryKey(session.id, scene.sceneIndex),
  }

  if (retryDownload && client.retryDownload) {
    // 客户端决定重试路径：有该场景的 URL → 只重下载；明确失效 → 客户端重提；
    // transient/5xx → 抛错由场景失败呈现。core 绝不 catch 后再次提交，避免重复计费。
    return await client.retryDownload(request)
  }

  return await client.generateOne(request)
}

/** 状态可能在 await 期间变化；用函数查询避免 TS 对已收窄类型的误判。 */
function isCancelled(session: GenerationSession): boolean {
  return (session.phase as SessionPhase) === 'cancelled'
}

function isIllustrating(session: GenerationSession): boolean {
  return (session.phase as SessionPhase) === 'illustrating'
}

function emitIllustration(events: GenerationEvents, generationId: string, scene: SceneSlot): void {
  const event = {
    type: 'illustration' as const,
    generationId,
    sceneIndex: scene.sceneIndex,
    status: scene.status,
    attempt: scene.attempt,
  }
  if (scene.message === undefined) {
    events.emit(event)
  } else {
    events.emit({ ...event, message: scene.message })
  }
}

/** 登记在途任务；取消时等待它们结束后再删临时目录。 */
export function trackTask(session: GenerationSession, task: Promise<unknown>): void {
  session.inFlight.add(task)
  void task.then(
    () => session.inFlight.delete(task),
    () => session.inFlight.delete(task),
  )
}
