import type {
  Clock,
  GeneratedImage,
  ImageClient,
  ImageGenerationRequest,
  IllustrationStore,
  RetryImageDownloadRequest,
  LibraryArchive,
  PromotedIllustration,
  SaveTempIllustrationInput,
  SecretCipher,
  SecretReadResult,
  SecretSettingKey,
  SettingsStore,
  StoryRepository,
  TempIllustration,
  TextClient,
  TextCompletionRequest,
} from '../contracts/ports'
import type { ServiceError } from '../contracts/errors'
import { serviceError } from '../contracts/errors'
import type {
  CreativeSeed,
  GenerationEvent,
  StoryDetail,
  StoryDigest,
  StoryIllustration,
  StoryListInput,
  StoryRecord,
  StoryRecordWithIllustrations,
  StorySummary,
} from '../contracts/types'
import type { Logger, LogContext, LogLevel } from '../logging/logger'
import type { RawStoryOutput } from '../validation/types'
import { createStoryService, type StoryService } from './story-service'

/**
 * StoryService 测试夹具（spec §6.1 + 票据 23）。
 *
 * 所有端口都是手写 fake：不联网、不碰文件系统、不依赖 SQLite；
 * 断言调用次数、顺序与入参，而不是内部实现。
 */

// ---------------------------------------------------------------------------
// 故事 fixture
// ---------------------------------------------------------------------------

const PARAGRAPH =
  '小松鼠在春日森林里走，它捡到一条红围巾，围巾软软的，还带着阳光的味道。它把围巾围在小兔子脖子上，小兔子笑起来，眼睛弯成小月牙。'

/** 6 段正文，CJK 378 字，落在 6–7 与 8–9 的硬边界内（测试会校验口径）。 */
export const DEFAULT_PARAGRAPHS: readonly string[] = Array.from(
  { length: 6 },
  (_, index) => `${PARAGRAPH}这是第${['一', '二', '三', '四', '五', '六'][index]}次相遇。`,
)

/** 上面 6 段的 CJK 汉字总数（手算，避免用被测函数自证）。 */
export const DEFAULT_WORD_COUNT = 378

export const DEFAULT_SCENES: RawStoryOutput['scenes'] = [
  {
    after_paragraph: 2,
    description:
      '小松鼠蹲在春日森林的老树下，爪子里捧着一条红围巾，阳光从枝叶间洒下来，地面有斑驳的光点。',
  },
  {
    after_paragraph: 5,
    description:
      '溪边的小兔子缩着肩膀发抖，小松鼠把红围巾绕到它脖子上，两只小动物并肩坐着，水面泛着暖暖的光。',
  },
]

export const THREE_SCENES: RawStoryOutput['scenes'] = [
  DEFAULT_SCENES[0]!,
  { ...DEFAULT_SCENES[1]!, after_paragraph: 4 },
  {
    after_paragraph: 6,
    description: '夕阳下的小路上，小松鼠和小兔子挥手道别，红围巾在风里轻轻飘动，影子被拉得很长。',
  },
]

export function makeRawStory(overrides: Partial<RawStoryOutput> = {}): RawStoryOutput {
  return {
    title: '春风里的红围巾',
    one_liner: '小松鼠把心爱的红围巾送给发抖的小兔子，友谊在春风里悄悄发芽。',
    paragraphs: [...DEFAULT_PARAGRAPHS],
    visual_anchor: '春日森林里的一只小松鼠，围着红围巾，水彩画面柔和',
    main_tag: '友谊',
    sub_tags: ['分享'],
    ending_form: '物件式',
    scenes: DEFAULT_SCENES.map((scene) => ({ ...scene })),
    self_check: {
      scores: { age_fit: 5, aftertaste: 4, childlike_language: 5, structure: 4 },
      weakest: '结尾略快，但暖意足够',
      resemblance: '无',
      adaptation_note: '无',
    },
    ...overrides,
  }
}

export function rawStoryJson(overrides: Partial<RawStoryOutput> = {}): string {
  return JSON.stringify(makeRawStory(overrides))
}

/** 随机惊喜的固定种子：对应 `random()` 恒为 0 的采样结果。 */
export const ZERO_RANDOM_SEED: CreativeSeed = {
  mainTag: '勇气',
  character: '小松鼠',
  scene: '春日森林',
  object: '围巾',
}

export function makeSurpriseStory(
  overrides: Partial<RawStoryOutput> = {},
  mainTag = ZERO_RANDOM_SEED.mainTag,
): RawStoryOutput {
  return makeRawStory({ main_tag: mainTag, ...overrides })
}

export function makeStorySummary(overrides: Partial<StorySummary> = {}): StorySummary {
  return {
    id: 'story-1',
    title: '春风里的红围巾',
    mainTag: '友谊',
    subTags: ['分享'],
    wordCount: 420,
    createdAt: '2026-12-02T11:00:00.000Z',
    coverUrl: 'storiette-image://story-1/0.png',
    ...overrides,
  }
}

export function makeStoryRecord(overrides: Partial<StoryRecord> = {}): StoryRecord {
  return {
    id: 'story-1',
    createdAt: '2026-12-02T11:00:00.000Z',
    ageBand: '6-7',
    mode: 'surprise',
    inspiration: null,
    seed: ZERO_RANDOM_SEED,
    title: '春风里的红围巾',
    oneLiner: '小松鼠把红围巾送给小兔子，友谊在春风里发芽。',
    paragraphs: [...DEFAULT_PARAGRAPHS],
    visualAnchor: '春日森林里的一只小松鼠，围着红围巾，水彩画面柔和',
    mainTag: '友谊',
    subTags: ['分享'],
    endingForm: '物件式',
    wordCount: DEFAULT_WORD_COUNT,
    preferredTags: null,
    textModel: 'test-model',
    imageModel: 'wan2.7-image',
    promptVersion: '1',
    selfCheck: {
      scores: { ageFit: 5, aftertaste: 4, childlikeLanguage: 5, structure: 4 },
      weakest: '',
      resemblance: '无',
      adaptationNote: '无',
    },
    ...overrides,
  }
}

export function makeStoryDetail(overrides: Partial<StoryDetail> = {}): StoryDetail {
  return {
    id: 'story-1',
    title: '春风里的红围巾',
    mainTag: '友谊',
    subTags: ['分享'],
    wordCount: 420,
    createdAt: '2026-12-02T11:00:00.000Z',
    ageBand: '6-7',
    mode: 'inspiration',
    inspiration: '一条红围巾',
    paragraphs: ['第一段。', '第二段。', '第三段。'],
    images: [
      { sceneIndex: 1, afterParagraph: 2, url: 'storiette-image://story-1/1.png' },
      { sceneIndex: 0, afterParagraph: 1, url: 'storiette-image://story-1/0.png' },
    ],
    ...overrides,
  }
}

// ---------------------------------------------------------------------------
// fake 端口
// ---------------------------------------------------------------------------

export interface RecordingLogger extends Logger {
  entries: Array<{ level: LogLevel; event: string; context?: LogContext }>
}

export function createRecordingLogger(): RecordingLogger {
  const entries: RecordingLogger['entries'] = []
  const push = (level: LogLevel) => (event: string, context?: LogContext) => {
    entries.push({ level, event, context })
  }
  return {
    entries,
    debug: push('debug'),
    info: push('info'),
    warn: push('warn'),
    error: push('error'),
  }
}

export type TextResponder = (
  request: TextCompletionRequest,
  callIndex: number,
) => string | Promise<string>

export type TextResponse = string | Error | ServiceError | TextResponder

export interface FakeTextClient extends TextClient {
  calls: TextCompletionRequest[]
  responses: TextResponse[]
  enqueue(response: TextResponse): void
}

export function createFakeTextClient(responses: TextResponse[] = []): FakeTextClient {
  const calls: TextCompletionRequest[] = []
  const queue = [...responses]

  return {
    calls,
    responses: queue,
    enqueue(response) {
      queue.push(response)
    },
    async complete(request) {
      const callIndex = calls.length
      calls.push(request)
      const next = queue.shift()
      if (next === undefined) {
        throw new Error(`未预期的文本调用（第 ${callIndex + 1} 次）`)
      }
      const response =
        typeof next === 'string'
          ? Promise.resolve(next)
          : typeof next === 'function'
            ? Promise.resolve(next(request, callIndex))
            : Promise.reject(next)
      return await abortable(response, request.signal)
    },
  }
}

export type ImageResponder = (
  request: ImageGenerationRequest,
  callIndex: number,
) => GeneratedImage | Promise<GeneratedImage>

export interface FakeImageClient extends ImageClient {
  calls: ImageGenerationRequest[]
  retryCalls: RetryImageDownloadRequest[]
  /** 仅手动重试插图使用；客户端未提供时 core 回退 `generateOne`。 */
  retryDownload?(request: RetryImageDownloadRequest): Promise<GeneratedImage>
}

export function generatedImage(bytes: number[] = [1, 2, 3]): GeneratedImage {
  return { bytes: Uint8Array.from(bytes), ext: 'png', mime: 'image/png' }
}

export interface FakeImageOptions {
  responder?: ImageResponder
  retryResponder?: ImageResponder
  withRetryDownload?: boolean
}

export function createFakeImageClient(options: FakeImageOptions = {}): FakeImageClient {
  const calls: ImageGenerationRequest[] = []
  const retryCalls: RetryImageDownloadRequest[] = []
  const responder = options.responder ?? (() => generatedImage())
  const retryResponder = options.retryResponder
  const withRetryDownload = options.withRetryDownload ?? true

  const generateOne = async (request: ImageGenerationRequest): Promise<GeneratedImage> => {
    const callIndex = calls.length
    calls.push(request)
    return await abortable(Promise.resolve(responder(request, callIndex)), request.signal)
  }

  const client: FakeImageClient = {
    calls,
    retryCalls,
    generateOne,
    async testImage() {
      return { ok: true, latencyMs: 1 }
    },
  }

  if (withRetryDownload) {
    client.retryDownload = async (request) => {
      const callIndex = retryCalls.length
      retryCalls.push(request)
      if (retryResponder) {
        return await abortable(Promise.resolve(retryResponder(request, callIndex)), request.signal)
      }
      // 默认模拟「签名 URL 已失效」：core 应回退重新提交任务。
      throw serviceError('E_ILLUSTRATION_FAILED', '图片链接已失效', { status: 410 })
    }
  }

  return client
}

export interface RecordedInsert {
  story: StoryRecord
  illustrations: StoryIllustration[]
}

export interface FakeRepository extends StoryRepository {
  inserts: RecordedInsert[]
  listQueries: StoryListInput[]
  loadIds: string[]
  deleteCalls: string[]
  recentCalls: number[]
  recentRows: StoryDigest[]
  listRows: StorySummary[]
  detail: StoryDetail | null
  insertFailure: unknown
  deleteFailure: unknown
  journal: string[]
}

export function createFakeRepository(
  options: {
    recentRows?: StoryDigest[]
    listRows?: StorySummary[]
    detail?: StoryDetail | null
    journal?: string[]
  } = {},
): FakeRepository {
  const inserts: RecordedInsert[] = []
  const journal = options.journal ?? []
  return {
    inserts,
    listQueries: [],
    loadIds: [],
    deleteCalls: [],
    recentCalls: [],
    recentRows: options.recentRows ?? [],
    listRows: options.listRows ?? [],
    detail: options.detail === undefined ? makeStoryDetail() : options.detail,
    insertFailure: null,
    deleteFailure: null,
    journal,
    async insertStory(story, illustrations) {
      journal.push(`insert:${story.id}`)
      if (this.insertFailure) {
        throw this.insertFailure
      }
      inserts.push({ story, illustrations })
    },
    async list(query) {
      this.listQueries.push(query)
      return this.listRows
    },
    async load(storyId) {
      this.loadIds.push(storyId)
      if (this.detail === null) {
        throw serviceError('E_NOT_FOUND', '故事不存在')
      }
      return this.detail
    },
    async exists(storyId) {
      return inserts.some((insert) => insert.story.id === storyId)
    },
    async deleteStory(storyId) {
      this.deleteCalls.push(storyId)
      journal.push(`delete:${storyId}`)
      if (this.deleteFailure) {
        throw this.deleteFailure
      }
      const index = inserts.findIndex((insert) => insert.story.id === storyId)
      if (index < 0) {
        throw serviceError('E_NOT_FOUND', '故事不存在')
      }
      inserts.splice(index, 1)
    },
    async recent(limit) {
      this.recentCalls.push(limit)
      return this.recentRows.slice(0, limit)
    },
    async listAllForExport(): Promise<StoryRecordWithIllustrations[]> {
      return []
    },
  }
}

export interface FakeIllustrationStore extends IllustrationStore {
  saveTempCalls: SaveTempIllustrationInput[]
  promoteCalls: Array<{ storyId: string; files: TempIllustration[] }>
  deleteFinalCalls: string[]
  deleteGenerationCalls: string[]
  promoteFailure: unknown
  deleteFinalFailure: unknown
  journal: string[]
}

export function createFakeIllustrationStore(journal: string[] = []): FakeIllustrationStore {
  return {
    saveTempCalls: [],
    promoteCalls: [],
    deleteFinalCalls: [],
    deleteGenerationCalls: [],
    promoteFailure: null,
    deleteFinalFailure: null,
    journal,
    async saveTemp(input) {
      this.saveTempCalls.push(input)
      return {
        generationId: input.generationId,
        sceneIndex: input.sceneIndex,
        fileName: `${input.sceneIndex}.${input.ext}`,
        tempPath: `/tmp/generations/${input.generationId}/${input.sceneIndex}.${input.ext}`,
      }
    },
    async promote(storyId, files) {
      this.promoteCalls.push({ storyId, files })
      journal.push(`promote:${storyId}`)
      if (this.promoteFailure) {
        throw this.promoteFailure
      }
      const sorted = [...files].sort((left, right) => left.sceneIndex - right.sceneIndex)
      return sorted.map((file): PromotedIllustration => ({
        storyId,
        sceneIndex: file.sceneIndex,
        fileName: file.fileName,
        path: `illustrations/${storyId}/${file.fileName}`,
      }))
    },
    async deleteFinal(storyId) {
      this.deleteFinalCalls.push(storyId)
      journal.push(`deleteFinal:${storyId}`)
      if (this.deleteFinalFailure) {
        throw this.deleteFinalFailure
      }
    },
    async deleteGeneration(generationId) {
      this.deleteGenerationCalls.push(generationId)
      journal.push(`deleteGeneration:${generationId}`)
    },
    resolveFinalPath(storyId, fileName) {
      return `/illustrations/${storyId}/${fileName}`
    },
    async sweep() {
      return { sweptTemp: 0, sweptOrphans: 0, errors: 0 }
    },
  }
}

export interface FakeSettingsStore extends SettingsStore {
  values: Map<string, string>
}

export function createFakeSettingsStore(initial: Record<string, string> = {}): FakeSettingsStore {
  const values = new Map(Object.entries(initial))
  return {
    values,
    async get(key) {
      return values.get(key) ?? null
    },
    async set(key, value) {
      values.set(key, value)
    },
    async delete(key) {
      values.delete(key)
    },
    async all() {
      return Object.fromEntries(values)
    },
  }
}

export interface FakeCipher extends SecretCipher {
  plaintexts: Map<SecretSettingKey, string>
  reads: Array<{ key: SecretSettingKey; storedValue: string | null }>
  available: boolean
}

export function createFakeCipher(
  options: {
    plaintexts?: Partial<Record<SecretSettingKey, string>>
    available?: boolean
  } = {},
): FakeCipher {
  const plaintexts = new Map<SecretSettingKey, string>(
    Object.entries(options.plaintexts ?? {}) as Array<[SecretSettingKey, string]>,
  )
  const reads: FakeCipher['reads'] = []
  const fake: FakeCipher = {
    plaintexts,
    reads,
    available: options.available ?? true,
    isAvailable() {
      return fake.available
    },
    encrypt(plaintext) {
      return `enc:v1:${plaintext}`
    },
    read(key: SecretSettingKey, storedValue: string | null): SecretReadResult {
      reads.push({ key, storedValue })
      const plaintext = plaintexts.get(key) ?? null
      return {
        plaintext,
        configured: plaintext !== null,
        hint: plaintext === null ? '' : `…${plaintext.slice(-4)}`,
      }
    },
    remember(key, plaintext) {
      if (plaintext === null) {
        plaintexts.delete(key)
      } else {
        plaintexts.set(key, plaintext)
      }
    },
  }
  return fake
}

export interface FakeClock extends Clock {
  nowCalls: number
  setNow(now: Date): void
}

export function createFakeClock(now = new Date('2026-12-02T12:00:00.000Z')): FakeClock {
  let current = now
  const fake: FakeClock = {
    nowCalls: 0,
    now() {
      fake.nowCalls += 1
      return new Date(current.getTime())
    },
    setNow(next) {
      current = next
    },
  }
  return fake
}

export interface FakeArchive extends LibraryArchive {
  exportCalls: string[]
  importCalls: string[]
  exportResult: { storyCount: number; illustrationCount: number }
  importResult: { imported: number; skipped: number; failed: number; warnings: string[] }
  exportFailure: unknown
  importFailure: unknown
}

export function createFakeArchive(): FakeArchive {
  return {
    exportCalls: [],
    importCalls: [],
    exportResult: { storyCount: 2, illustrationCount: 3 },
    importResult: { imported: 1, skipped: 1, failed: 0, warnings: ['已跳过同 id 的故事'] },
    exportFailure: null,
    importFailure: null,
    async exportToFile(filePath) {
      this.exportCalls.push(filePath)
      if (this.exportFailure) {
        throw this.exportFailure
      }
      return this.exportResult
    },
    async importFromFile(filePath) {
      this.importCalls.push(filePath)
      if (this.importFailure) {
        throw this.importFailure
      }
      return this.importResult
    },
  }
}

// ---------------------------------------------------------------------------
// 组装
// ---------------------------------------------------------------------------

/** fake 网络请求对取消的响应：signal 中止即以 E_CANCELLED 拒绝。 */
function abortable<T>(promise: Promise<T>, signal?: AbortSignal): Promise<T> {
  if (signal === undefined) {
    return promise
  }
  if (signal.aborted) {
    return Promise.reject(serviceError('E_CANCELLED', '请求已取消'))
  }
  return new Promise<T>((resolve, reject) => {
    const onAbort = (): void => {
      reject(serviceError('E_CANCELLED', '请求已取消'))
    }
    signal.addEventListener('abort', onAbort, { once: true })
    promise.then(
      (value) => {
        signal.removeEventListener('abort', onAbort)
        resolve(value)
      },
      (error: unknown) => {
        signal.removeEventListener('abort', onAbort)
        reject(error)
      },
    )
  })
}

export interface HarnessOptions {
  textResponses?: TextResponse[]
  imageResponder?: ImageResponder
  imageRetryResponder?: ImageResponder
  settings?: Record<string, string>
  textApiKey?: string | null
  imageApiKey?: string | null
  recent?: StoryDigest[]
  now?: Date
  random?: () => number
}

export interface Harness {
  service: StoryService
  text: FakeTextClient
  images: FakeImageClient
  repository: FakeRepository
  illustrationStore: FakeIllustrationStore
  archive: FakeArchive
  settings: FakeSettingsStore
  cipher: FakeCipher
  clock: FakeClock
  logger: RecordingLogger
  journal: string[]
}

export function createHarness(options: HarnessOptions = {}): Harness {
  const journal: string[] = []
  const settings = createFakeSettingsStore(
    options.settings ?? {
      'text.baseUrl': 'https://api.test/v1',
      'text.model': 'test-model',
      'text.apiKey': 'enc:v1:saved-text',
      'image.dashscopeApiKey': 'enc:v1:saved-image',
    },
  )
  const textApiKey = options.textApiKey === undefined ? 'sk-text' : options.textApiKey
  const imageApiKey = options.imageApiKey === undefined ? 'sk-image' : options.imageApiKey
  const cipher = createFakeCipher({
    plaintexts: {
      ...(textApiKey === null ? {} : { 'text.apiKey': textApiKey }),
      ...(imageApiKey === null ? {} : { 'image.dashscopeApiKey': imageApiKey }),
    },
  })
  const text = createFakeTextClient(options.textResponses ?? [rawStoryJson()])
  const images = createFakeImageClient({
    responder: options.imageResponder,
    retryResponder: options.imageRetryResponder,
  })
  const repository = createFakeRepository({ recentRows: options.recent ?? [], journal })
  const illustrationStore = createFakeIllustrationStore(journal)
  const archive = createFakeArchive()
  const clock = createFakeClock(options.now)
  const logger = createRecordingLogger()

  const service = createStoryService({
    textClient: text,
    imageClient: images,
    repository,
    settingsStore: settings,
    illustrationStore,
    archive,
    cipher,
    clock,
    logger,
    random: options.random ?? (() => 0),
  })

  return {
    service,
    text,
    images,
    repository,
    illustrationStore,
    archive,
    settings,
    cipher,
    clock,
    logger,
    journal,
  }
}

// ---------------------------------------------------------------------------
// 事件记录与等待
// ---------------------------------------------------------------------------

export interface EventRecorder {
  events: GenerationEvent[]
  unsubscribe(): void
}

export function recordEvents(service: StoryService): EventRecorder {
  const events: GenerationEvent[] = []
  const unsubscribe = service.subscribe((event) => events.push(event))
  return { events, unsubscribe }
}

export type TerminalEvent = Extract<GenerationEvent, { type: 'done' | 'failed' | 'cancelled' }>

export function terminalEvent(
  events: readonly GenerationEvent[],
  generationId: string,
): TerminalEvent | undefined {
  return events.find(
    (event): event is TerminalEvent =>
      (event.type === 'done' || event.type === 'failed' || event.type === 'cancelled') &&
      event.generationId === generationId,
  )
}

export function statePhases(events: readonly GenerationEvent[], generationId: string): string[] {
  return events
    .filter(
      (event): event is Extract<GenerationEvent, { type: 'state' }> =>
        event.type === 'state' && event.generationId === generationId,
    )
    .map((event) => event.phase)
}

export function illustrationEvents(
  events: readonly GenerationEvent[],
  generationId: string,
): Array<Extract<GenerationEvent, { type: 'illustration' }>> {
  return events.filter(
    (event): event is Extract<GenerationEvent, { type: 'illustration' }> =>
      event.type === 'illustration' && event.generationId === generationId,
  )
}

export async function waitFor(
  condition: () => boolean,
  description: string,
  timeoutMs = 2000,
): Promise<void> {
  const deadline = Date.now() + timeoutMs
  while (!condition()) {
    if (Date.now() > deadline) {
      throw new Error(`等待超时：${description}`)
    }
    await new Promise((resolve) => setTimeout(resolve, 1))
  }
}

export async function waitForTerminal(
  recorder: EventRecorder,
  generationId: string,
): Promise<TerminalEvent> {
  await waitFor(
    () => terminalEvent(recorder.events, generationId) !== undefined,
    `generation ${generationId} 进入终态`,
  )
  return terminalEvent(recorder.events, generationId)!
}

export interface Deferred<T> {
  promise: Promise<T>
  resolve(value: T): void
  reject(error: unknown): void
}

export function deferred<T>(): Deferred<T> {
  let resolve!: (value: T) => void
  let reject!: (error: unknown) => void
  const promise = new Promise<T>((resolvePromise, rejectPromise) => {
    resolve = resolvePromise
    reject = rejectPromise
  })
  return { promise, resolve, reject }
}
