import { ERROR_CODES, serviceError, toServiceError } from '../contracts/errors'
import type { ServiceError } from '../contracts/errors'
import type {
  Clock,
  IllustrationStore,
  ImageClient,
  LibraryArchive,
  SecretCipher,
  SettingsStore,
  StoryRepository,
  TextClient,
} from '../contracts/ports'
import type {
  ActiveGenerationView,
  BuildPrintDocumentInput,
  FailureReason,
  GenerateInput,
  GenerationEvent,
  GenerationIdInput,
  GenerationPhase,
  IllustrationCommandInput,
  LibraryExportSummary,
  LibraryImportSummary,
  PrintDocument,
  StoryDetail,
  StoryDigest,
  StoryIdInput,
  StoryListInput,
  StorySummary,
} from '../contracts/types'
import type { Logger } from '../logging/logger'
import { AVOID_LIST_LIMIT } from '../prompt/avoid-list'
import { SYSTEM_PROMPT } from '../prompt/system-prompt'
import { renderUserMessage } from '../prompt/templates'
import { buildAvoidList } from '../seed/avoid-list'
import { sampleSeed } from '../seed/sample-seed'
import type { RecentStoryForDedup } from '../seed/types'
import { SETTINGS_KEYS } from '../settings/settings-service'
import { parseStoryJson } from '../validation/parse-story-json'
import type { RawStoryOutput, ValidationIssue } from '../validation/types'
import { validateStory, type ValidateStoryInput } from '../validation/validate-story'
import { createGenerationEvents, type GenerationEventListener } from './events'
import {
  allScenesDecided,
  canRetryScene,
  canSkipScene,
  createSceneSlots,
  readyScenes,
  runScene,
  trackTask,
  type IllustrationContext,
} from './illustration-runner'
import { buildPrintDocument as projectPrintDocument } from './print-document'
import { saveStory } from './save-story'
import {
  createSession,
  normalizeGenerateInput,
  transition,
  type GenerationSession,
  type NormalizedGenerateInput,
  type SceneSlot,
  type SessionPhase,
  type StoryConfigSnapshot,
} from './session'

/**
 * 应用级 AI 编排接缝（spec §6.1）。唯一入口；main 只做 IPC 转发与依赖装配。
 */
export interface StoryService {
  generate(input: GenerateInput): Promise<{ generationId: string }>
  retryGeneration(input: GenerationIdInput): Promise<void>
  retryIllustration(input: IllustrationCommandInput): Promise<void>
  skipIllustration(input: IllustrationCommandInput): Promise<void>
  cancelGeneration(input: GenerationIdInput): Promise<void>
  /** 窗口重载恢复入口的只读查询；done/cancelled/无会话返回 null。 */
  getActiveGeneration(): Promise<ActiveGenerationView | null>
  list(input: StoryListInput): Promise<StorySummary[]>
  load(input: StoryIdInput): Promise<StoryDetail>
  deleteStory(input: StoryIdInput): Promise<void>
  buildPrintDocument(input: BuildPrintDocumentInput): Promise<PrintDocument>
  exportLibrary(filePath: string): Promise<LibraryExportSummary>
  importLibrary(filePath: string): Promise<LibraryImportSummary>
  subscribe(listener: GenerationEventListener): () => void
}

export interface StoryServiceDeps {
  textClient: TextClient
  /** 客户端可选提供 retryDownload；core 只按合同调用，不做回退重提。 */
  imageClient: ImageClient
  repository: StoryRepository
  settingsStore: SettingsStore
  illustrationStore: IllustrationStore
  archive: LibraryArchive
  cipher: SecretCipher
  clock: Clock
  logger: Logger
  /** 随机惊喜采样源；测试注入确定性序列。 */
  random?: () => number
}

interface TextStageOptions {
  diagnosis: readonly ValidationIssue[]
  rawOutputExcerpt?: string
}

/**
 * `StoryService` 实现。
 *
 * 会话全在内存（ADR-0001）：文本闸门通过前不碰图像 API；插图全部并行；
 * 只有 `illustrating` 结算为 done 时保存一次。事件先更新内存状态再发。
 */
export function createStoryService(deps: StoryServiceDeps): StoryService {
  const events = createGenerationEvents(deps.logger)
  const random = deps.random ?? Math.random
  /** 已取消的 generationId：对已取消会话的 retry/skip 返回 E_CANCELLED。 */
  const cancelledIds = new Set<string>()

  let currentSession: GenerationSession | null = null
  let starting = false

  async function generate(input: GenerateInput): Promise<{ generationId: string }> {
    if (currentSession !== null || starting) {
      throw busyError()
    }

    const normalized = normalizeGenerateInput(input)
    starting = true

    let session: GenerationSession
    try {
      const config = await snapshotConfig()
      const recent = await loadRecent(normalized)
      const seed =
        normalized.mode === 'surprise'
          ? sampleSeed({
              recentMainTags: recent.map((entry) => entry.mainTag),
              rng: random,
            })
          : null
      session = createSession({
        id: newGenerationId(),
        input: normalized,
        config,
        seed,
        avoidList: normalized.regenerate ? bridgeAvoidList(recent) : [],
        runStartedAt: deps.clock.now().getTime(),
      })
      currentSession = session
    } finally {
      starting = false
    }

    deps.logger.info('story.generate.start', {
      generationId: session.id,
      ageBand: normalized.ageBand,
      mode: normalized.mode,
      regenerate: normalized.regenerate,
    })

    const task = runTextStage(session, { diagnosis: [] })
    trackTask(session, task)
    return { generationId: session.id }
  }

  async function snapshotConfig(): Promise<StoryConfigSnapshot> {
    const all = await deps.settingsStore.all()
    const textKey = deps.cipher.read(
      SETTINGS_KEYS.textApiKey,
      all[SETTINGS_KEYS.textApiKey] ?? null,
    )
    const imageKey = deps.cipher.read(
      SETTINGS_KEYS.imageApiKey,
      all[SETTINGS_KEYS.imageApiKey] ?? null,
    )

    const baseUrl = all[SETTINGS_KEYS.textBaseUrl] ?? ''
    const model = all[SETTINGS_KEYS.textModel] ?? ''
    const missing: string[] = []
    if (baseUrl.trim().length === 0) {
      missing.push(SETTINGS_KEYS.textBaseUrl)
    }
    if (model.trim().length === 0) {
      missing.push(SETTINGS_KEYS.textModel)
    }
    if (textKey.plaintext === null || textKey.plaintext.trim().length === 0) {
      missing.push(SETTINGS_KEYS.textApiKey)
    }
    if (imageKey.plaintext === null || imageKey.plaintext.trim().length === 0) {
      missing.push(SETTINGS_KEYS.imageApiKey)
    }

    if (missing.length > 0 || textKey.plaintext === null || imageKey.plaintext === null) {
      throw serviceError(ERROR_CODES.configMissing, '请先完成文本接口与图像密钥设置', { missing })
    }

    return {
      text: { baseUrl, model, apiKey: textKey.plaintext },
      image: { apiKey: imageKey.plaintext },
    }
  }

  async function loadRecent(input: NormalizedGenerateInput): Promise<StoryDigest[]> {
    // 灵感模式不换一篇时既无避免清单也不需要剔除最近主标签。
    if (input.mode === 'inspiration' && !input.regenerate) {
      return []
    }
    return await deps.repository.recent(AVOID_LIST_LIMIT)
  }

  /**
   * 15 号票的 `buildAvoidList` 用蛇形字段（spec §4.8），13 号票的模板用驼峰；
   * 桥接归本票。
   */
  function bridgeAvoidList(recent: readonly StoryDigest[]): StoryDigest[] {
    const forDedup: RecentStoryForDedup[] = recent.map((entry) => ({
      title: entry.title,
      one_liner: entry.oneLiner,
      main_tag: entry.mainTag,
      ending_form: entry.endingForm,
    }))
    return buildAvoidList(forDedup).map((entry) => ({
      title: entry.title,
      oneLiner: entry.one_liner,
      mainTag: entry.main_tag,
      endingForm: entry.ending_form,
    }))
  }

  async function runTextStage(
    session: GenerationSession,
    options: TextStageOptions,
  ): Promise<void> {
    try {
      moveToPhase(session, 'generating')

      let firstRaw: string
      try {
        firstRaw = await callText(session, options.diagnosis, options.rawOutputExcerpt)
      } catch (error) {
        handleStageFailure(session, 'text', error)
        return
      }
      if (isCancelled(session)) {
        return
      }

      session.lastRawOutput = firstRaw
      moveToPhase(session, 'validating')
      const first = validateStory(buildValidateInput(session, firstRaw))

      if (first.ok) {
        logSoftWarnings(session, first.warnings)
        enterIllustrating(session, firstRaw)
        return
      }

      session.issues = [...first.issues]
      moveToPhase(session, 'rewriting')

      let secondRaw: string
      try {
        secondRaw = await callText(
          session,
          first.issues,
          hasJsonParseIssue(first.issues) ? firstRaw : undefined,
        )
      } catch (error) {
        handleStageFailure(session, 'text', error)
        return
      }
      if (isCancelled(session)) {
        return
      }

      session.lastRawOutput = secondRaw
      const second = validateStory(buildValidateInput(session, secondRaw))
      if (second.ok) {
        logSoftWarnings(session, second.warnings)
        enterIllustrating(session, secondRaw)
        return
      }

      session.issues = [...second.issues]
      failSession(
        session,
        'validation',
        serviceError(ERROR_CODES.validationFailed, '故事未通过校验', {
          issues: second.issues,
        }),
      )
    } catch (error) {
      handleStageFailure(session, 'text', error)
    }
  }

  async function callText(
    session: GenerationSession,
    diagnosis: readonly ValidationIssue[],
    rawOutputExcerpt: string | undefined,
  ): Promise<string> {
    session.textCalls += 1
    const attempt = session.textCalls
    const templateSeed =
      session.seed === null
        ? undefined
        : {
            mainTag: session.seed.main_tag,
            character: session.seed.character,
            scene: session.seed.scene,
            object: session.seed.object,
          }
    const userMessage = renderUserMessage({
      ageBand: session.input.ageBand,
      mode: session.input.mode,
      inspiration: session.input.inspiration ?? undefined,
      regenerate: session.input.regenerate,
      seed: templateSeed,
      avoidList: session.avoidList,
      diagnosis: diagnosis.length > 0 ? diagnosis : undefined,
      rawOutputExcerpt,
    })

    const startedAt = Date.now()
    deps.logger.info('story.text.started', { generationId: session.id, attempt })
    const text = await deps.textClient.complete({
      baseUrl: session.config.text.baseUrl,
      apiKey: session.config.text.apiKey,
      model: session.config.text.model,
      messages: [
        { role: 'system', content: SYSTEM_PROMPT },
        { role: 'user', content: userMessage },
      ],
      signal: session.controller.signal,
    })
    deps.logger.info('story.text.completed', {
      generationId: session.id,
      attempt,
      elapsedMs: Date.now() - startedAt,
    })
    return text
  }

  function buildValidateInput(session: GenerationSession, raw: string): ValidateStoryInput {
    if (session.input.mode === 'surprise') {
      if (session.seed === null) {
        throw new Error('随机惊喜会话缺少种子')
      }
      return {
        raw,
        ageBand: session.input.ageBand,
        mode: 'surprise',
        seed: session.seed,
      }
    }
    return { raw, ageBand: session.input.ageBand, mode: 'inspiration' }
  }

  function enterIllustrating(session: GenerationSession, rawText: string): void {
    const parsed = parseStoryJson(rawText)
    if (!parsed.ok) {
      const issues = [parsed.issue]
      session.issues = issues
      failSession(
        session,
        'validation',
        serviceError(ERROR_CODES.validationFailed, '故事未通过校验', { issues }),
      )
      return
    }

    session.raw = parsed.value as unknown as RawStoryOutput
    moveToPhase(session, 'illustrating')
    session.scenes = createSceneSlots(session.raw.scenes)

    for (const scene of session.scenes) {
      emitIllustration(session, scene)
    }

    launchScenes(session)
  }

  function launchScenes(session: GenerationSession): void {
    const context = createIllustrationContext(session)
    for (const scene of session.scenes) {
      const task = runScene(context, scene)
        .then(() => settleSession(session))
        .catch((error: unknown) => handleStageFailure(session, 'illustration', error))
      trackTask(session, task)
    }
  }

  async function settleSession(session: GenerationSession): Promise<void> {
    if (session.phase !== 'illustrating' || session.saving) {
      return
    }
    if (!allScenesDecided(session.scenes)) {
      return
    }

    if (readyScenes(session.scenes).length === 0) {
      failSession(
        session,
        'illustration',
        explicitSceneError(session.scenes) ??
          serviceError(ERROR_CODES.illustrationFailed, '没有可用的插图，故事未保存'),
      )
      return
    }

    const raw = session.raw
    if (raw === null) {
      failSession(session, 'illustration', serviceError(ERROR_CODES.internal, '生成状态异常'))
      return
    }

    session.saving = true
    try {
      const saved = await saveStory(
        {
          store: deps.illustrationStore,
          repository: deps.repository,
          clock: deps.clock,
          logger: deps.logger,
        },
        {
          storyId: session.id,
          raw,
          input: session.input,
          seed: session.seed,
          textModel: session.config.text.model,
          scenes: session.scenes,
        },
      )
      if (isCancelled(session)) {
        return
      }
      session.saved = true
      transition(session, 'done')
      releaseSession(session)
      deps.logger.info('story.done', {
        generationId: session.id,
        storyId: saved.summary.id,
      })
      events.emit({ type: 'done', generationId: session.id, story: saved.summary })
    } catch (error) {
      session.saving = false
      if (isCancelled(session)) {
        return
      }
      // 入库失败时最终目录已被清理；ready 槽位不得再指向不存在的文件。
      resetToFailedScenes(session)
      failSession(session, 'illustration', toServiceError(error))
    }
  }

  async function retryGeneration(input: GenerationIdInput): Promise<void> {
    const session = currentSession
    if (session === null || session.id !== input.generationId) {
      throw sessionLookupError(input.generationId)
    }
    if (isCancelled(session)) {
      throw cancelledError()
    }
    if (session.phase !== 'failed') {
      throw invalidStateError('当前生成不可重试')
    }

    const stage = session.failureStage
    const retryDiagnosis = stage === 'validation' ? session.issues : []
    const rawOutputExcerpt =
      stage === 'validation' && hasJsonParseIssue(session.issues) && session.lastRawOutput !== null
        ? session.lastRawOutput
        : undefined
    // 诊断保留到下一次校验失败再覆盖；text 阶段失败时仍可回溯（ADR-0001 失败不落库）。
    session.failureStage = undefined
    // 本次运行起点：每次重试重新计时；单张插图重试/跳过不经过这里。
    session.runStartedAt = deps.clock.now().getTime()

    if (stage === 'illustration') {
      moveToPhase(session, 'illustrating')
      for (const scene of session.scenes) {
        if (scene.status === 'ready') {
          continue
        }
        scene.status = 'pending'
        scene.message = undefined
        scene.error = undefined
        emitIllustration(session, scene)
      }
      launchScenes(session)
      return
    }

    const task = runTextStage(session, {
      diagnosis: retryDiagnosis,
      rawOutputExcerpt,
    })
    trackTask(session, task)
  }

  async function retryIllustration(input: IllustrationCommandInput): Promise<void> {
    const session = currentSession
    if (session === null || session.id !== input.generationId) {
      throw sessionLookupError(input.generationId)
    }
    if (isCancelled(session)) {
      throw cancelledError()
    }
    if (session.phase !== 'illustrating') {
      throw invalidStateError('只有插图阶段可以重试单张插图')
    }
    if (session.saving) {
      throw invalidStateError('生成正在保存，请稍候')
    }
    const scene = findScene(session, input.sceneIndex)
    if (scene === null || !canRetryScene(scene)) {
      throw invalidStateError('该插图当前不可重试')
    }
    const context = createIllustrationContext(session)
    const task = runScene(context, scene, { retryDownload: true })
      .then(() => settleSession(session))
      .catch((error: unknown) => handleStageFailure(session, 'illustration', error))
    trackTask(session, task)
  }

  async function skipIllustration(input: IllustrationCommandInput): Promise<void> {
    const session = currentSession
    if (session === null || session.id !== input.generationId) {
      throw sessionLookupError(input.generationId)
    }
    if (isCancelled(session)) {
      throw cancelledError()
    }
    if (session.phase !== 'illustrating') {
      throw invalidStateError('只有插图阶段可以跳过插图')
    }
    if (session.saving) {
      throw invalidStateError('生成正在保存，请稍候')
    }
    const scene = findScene(session, input.sceneIndex)
    if (scene === null || !canSkipScene(scene)) {
      throw invalidStateError('插图连续失败 2 次后才能跳过')
    }

    scene.status = 'skipped'
    scene.message = undefined
    scene.error = undefined
    scene.temp = undefined
    emitIllustration(session, scene)
    deps.logger.info('story.illustration.skipped', {
      generationId: session.id,
      sceneIndex: scene.sceneIndex,
      attempt: scene.attempt,
    })
    const task = settleSession(session).catch((error: unknown) =>
      handleStageFailure(session, 'illustration', error),
    )
    trackTask(session, task)
  }

  async function deleteStory(input: StoryIdInput): Promise<void> {
    // 先删库：数据库失败时故事行与插图文件都保留，不产生半删状态。
    await deps.repository.deleteStory(input.storyId)
    try {
      await deps.illustrationStore.deleteFinal(input.storyId)
    } catch (error) {
      // 清理失败只记日志，由启动孤儿清扫兜底；不向用户报错。
      deps.logger.warn('story.delete.cleanup-failed', {
        storyId: input.storyId,
        reason: error instanceof Error ? error.name : 'unknown',
      })
    }
    deps.logger.info('story.deleted', { storyId: input.storyId })
  }

  async function cancelGeneration(input: GenerationIdInput): Promise<void> {
    const session = currentSession
    if (session === null || session.id !== input.generationId) {
      throw notFoundError()
    }
    if (isCancelled(session)) {
      throw notFoundError()
    }

    // 正在入库的成品已经不可回滚；等它落地，成功后取消视为找不到会话。
    if (session.saving) {
      await Promise.allSettled([...session.inFlight])
      if (currentSession !== session) {
        throw notFoundError()
      }
    }

    transition(session, 'cancelled')
    session.controller.abort()

    // 先等在途请求落地，避免删除临时目录后又有 saveTemp 写回文件。
    await Promise.allSettled([...session.inFlight])
    try {
      await deps.illustrationStore.deleteGeneration(session.id)
    } catch (error) {
      deps.logger.warn('story.cancel.cleanup-failed', {
        generationId: session.id,
        reason: error instanceof Error ? error.name : 'unknown',
      })
    }

    releaseSession(session)
    cancelledIds.add(session.id)
    if (cancelledIds.size > 20) {
      const oldest = cancelledIds.values().next().value
      if (oldest !== undefined) {
        cancelledIds.delete(oldest)
      }
    }
    deps.logger.info('story.cancelled', { generationId: session.id })
    events.emit({ type: 'cancelled', generationId: session.id })
  }

  /**
   * 恢复入口（spec §5）：只读快照，不改变会话。
   * done/cancelled 会话已被释放；failed 会话保留并附带失败阶段。
   */
  async function getActiveGeneration(): Promise<ActiveGenerationView | null> {
    const session = currentSession
    if (session === null || session.phase === 'done' || session.phase === 'cancelled') {
      return null
    }
    if (session.phase === 'failed') {
      return session.failureStage === undefined
        ? { generationId: session.id, phase: 'failed' }
        : { generationId: session.id, phase: 'failed', failureStage: session.failureStage }
    }
    return { generationId: session.id, phase: session.phase }
  }

  function createIllustrationContext(session: GenerationSession): IllustrationContext {
    return {
      session,
      client: deps.imageClient,
      store: deps.illustrationStore,
      events,
      logger: deps.logger,
    }
  }

  function findScene(session: GenerationSession, sceneIndex: number): SceneSlot | null {
    return session.scenes.find((scene) => scene.sceneIndex === sceneIndex) ?? null
  }

  function moveToPhase(session: GenerationSession, phase: GenerationPhase): void {
    transition(session, phase as SessionPhase)
    deps.logger.info('story.phase', {
      generationId: session.id,
      phase,
      elapsedMs: deps.clock.now().getTime() - session.startedAt,
    })
    events.emit({ type: 'state', generationId: session.id, phase })
  }

  function emitIllustration(session: GenerationSession, scene: SceneSlot): void {
    const event: GenerationEvent = {
      type: 'illustration',
      generationId: session.id,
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

  function logSoftWarnings(
    session: GenerationSession,
    warnings: readonly { code: string; path: string }[],
  ): void {
    for (const warning of warnings) {
      deps.logger.info('story.validation.soft', {
        generationId: session.id,
        code: warning.code,
        path: warning.path,
      })
    }
  }

  function failSession(
    session: GenerationSession,
    stage: 'text' | 'validation' | 'illustration',
    error: ServiceError,
  ): void {
    if (isCancelled(session) || session.phase === 'failed' || session.phase === 'done') {
      return
    }
    const normalized = toServiceError(error)
    const reason = failureReasonFor(stage, normalized)
    const elapsedMs = Math.max(0, deps.clock.now().getTime() - session.runStartedAt)
    session.failureStage = stage
    transition(session, 'failed')
    deps.logger.error('story.failed', {
      generationId: session.id,
      stage,
      reason,
      elapsedMs,
      code: normalized.code,
    })
    events.emit({
      type: 'failed',
      generationId: session.id,
      stage,
      reason,
      elapsedMs,
      error: normalized,
      canRetry: true,
    })
  }

  function handleStageFailure(
    session: GenerationSession,
    stage: 'text' | 'validation' | 'illustration',
    error: unknown,
  ): void {
    if (session.phase === 'failed' || isCancelled(session) || session.phase === 'done') {
      return
    }
    failSession(session, stage, toServiceError(error))
  }

  function resetToFailedScenes(session: GenerationSession): void {
    for (const scene of session.scenes) {
      if (scene.status === 'ready') {
        scene.status = 'failed'
        scene.temp = undefined
      }
    }
  }

  function releaseSession(session: GenerationSession): void {
    if (currentSession === session) {
      currentSession = null
    }
  }

  function sessionLookupError(generationId: string) {
    return cancelledIds.has(generationId) ? cancelledError() : notFoundError()
  }

  return {
    generate,
    retryGeneration,
    retryIllustration,
    skipIllustration,
    cancelGeneration,
    getActiveGeneration,
    list: (input) => deps.repository.list(input),
    load: (input) => deps.repository.load(input.storyId),
    deleteStory,
    async buildPrintDocument(input) {
      const detail = await deps.repository.load(input.storyId)
      return projectPrintDocument(detail, input.includePinyin)
    },
    exportLibrary: (filePath) => deps.archive.exportToFile(filePath),
    importLibrary: (filePath) => deps.archive.importFromFile(filePath),
    subscribe: (listener) => events.subscribe(listener),
  }
}

function newGenerationId(): string {
  return globalThis.crypto.randomUUID()
}

function hasJsonParseIssue(issues: readonly ValidationIssue[]): boolean {
  return issues.some((issue) => issue.code === 'JSON_PARSE')
}

/** 失败原因映射（spec §5）：stage 优先，其次看错误细节里的 reason/status。 */
function failureReasonFor(
  stage: 'text' | 'validation' | 'illustration',
  error: ServiceError,
): FailureReason {
  if (stage === 'validation') {
    return 'validation'
  }

  const detailReason = detailsField(error.details, 'reason')
  if (detailReason === 'timeout' || detailReason === 'network') {
    return detailReason
  }

  const status = detailsField(error.details, 'status')
  if (status === 401 || status === 403) {
    return 'auth'
  }
  if (status === 429) {
    return 'rate_limit'
  }

  // 插图阶段的其余失败统一归 illustration；文本阶段的 5xx/未知归 internal。
  return stage === 'illustration' ? 'illustration' : 'internal'
}

function detailsField(details: unknown, key: string): unknown {
  if (typeof details !== 'object' || details === null) {
    return undefined
  }
  return (details as Record<string, unknown>)[key]
}

/**
 * 整篇插图失败时，若某个场景的原始错误本身带明确的传输原因
 * （timeout/network/auth/rate_limit），按该错误归因；否则归 illustration。
 */
function explicitSceneError(scenes: readonly SceneSlot[]): ServiceError | null {
  for (const scene of scenes) {
    const error = scene.error
    if (error === undefined) {
      continue
    }
    const reason = detailsField(error.details, 'reason')
    if (reason === 'timeout' || reason === 'network') {
      return error
    }
    const status = detailsField(error.details, 'status')
    if (status === 401 || status === 403 || status === 429) {
      return error
    }
  }
  return null
}

/** 状态可能在 await 期间被取消；用函数查询避免 TS 对已收窄类型的误判。 */
function isCancelled(session: GenerationSession): boolean {
  return (session.phase as SessionPhase) === 'cancelled'
}

function busyError() {
  return serviceError(ERROR_CODES.busy, '已有生成会话，请先取消或等待完成')
}

function notFoundError() {
  return serviceError(ERROR_CODES.notFound, '生成会话不存在')
}

function cancelledError() {
  return serviceError(ERROR_CODES.cancelled, '生成已取消')
}

function invalidStateError(message: string) {
  return serviceError(ERROR_CODES.invalidState, message)
}
