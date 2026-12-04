import type { Logger } from '../logging/logger'
import type {
  ImageExtension,
  LibraryExportSummary,
  LibraryImportSummary,
  StoryDetail,
  StoryDigest,
  StoryIllustration,
  StoryListInput,
  StoryRecord,
  StoryRecordWithIllustrations,
  StorySummary,
  TestResult,
} from './types'

/**
 * core 的 9 个注入端口（spec §6.1）。
 *
 * 真实网络/文件/钥匙串实现只在 main 装配；core 与测试只依赖这些接口。
 * 签名以 spec §6.1 与下游票（17–25）的需要为准，实现票不得擅自修改。
 */

export interface Clock {
  now(): Date
}

export interface TextCompletionRequest {
  baseUrl: string
  apiKey: string
  model: string
  messages: Array<{ role: 'system' | 'user'; content: string }>
  signal?: AbortSignal
}

export interface TextClient {
  /** 返回 `choices[0].message.content` 的纯文本；请求体只含 model 与 messages。 */
  complete(request: TextCompletionRequest): Promise<string>
}

export interface ImageGenerationRequest {
  prompt: string
  apiKey: string
  signal?: AbortSignal
  /**
   * 场景级重试凭据（`${generationId}:${sceneIndex}`）。客户端按此键在内存里
   * 记住该次成功任务的签名 URL，手动重试时优先复用；URL 仅内存，绝不落盘、
   * 写日志或进入错误详情。
   */
  retryKey?: string
}

export interface GeneratedImage {
  bytes: Uint8Array
  ext: ImageExtension
  mime: string
}

export interface ImageTestRequest {
  apiKey: string
  acknowledgeCost: true
  signal?: AbortSignal
}

export interface RetryImageDownloadRequest extends ImageGenerationRequest {
  /** 上次成功任务的图片 URL；仅内存传递，缺省时按 `retryKey` / 最近一次 URL 查找。 */
  url?: string
}

export interface ImageClient {
  /** 单张生成；并行、重试与跳过的编排在 StoryService，客户端不碰文件系统。 */
  generateOne(request: ImageGenerationRequest): Promise<GeneratedImage>
  /** 测试连接：真实生成 1 张 768×768 图，只验证任务成功，不下载。 */
  testImage(request: ImageTestRequest): Promise<TestResult>
  /**
   * 可选：手动重试单张。按 `retryKey` 找到上次成功 URL 时只重新下载；仅当
   * 下载遇到明确失效（401/403/404/410）才重新提交任务，瞬时/5xx 直接抛错，
   * 避免重复计费（spec §5.2）。URL 仅保存在内存，绝不落盘、写日志或进错误详情。
   */
  retryDownload?(request: RetryImageDownloadRequest): Promise<GeneratedImage>
}

export interface StoryRepository {
  /** 单事务插入故事与插图行；任一步失败回滚。 */
  insertStory(story: StoryRecord, illustrations: StoryIllustration[]): Promise<void>
  /** `created_at DESC`；`tag` 匹配主标签或任一辅标签。 */
  list(query: StoryListInput): Promise<StorySummary[]>
  load(storyId: string): Promise<StoryDetail>
  exists(storyId: string): Promise<boolean>
  /**
   * 删除故事行；`story_illustrations` 由外键 `ON DELETE CASCADE` 级联。
   * 行不存在抛 `E_NOT_FOUND`（不是幂等成功），避免界面误报删除成功。
   */
  deleteStory(storyId: string): Promise<void>
  /** 换一篇的避免清单来源，最多 `limit` 条，按 `created_at DESC`。 */
  recent(limit: number): Promise<StoryDigest[]>
  /** 导出包数据源：完整故事 + 插图行。 */
  listAllForExport(): Promise<StoryRecordWithIllustrations[]>
}

export interface SettingsStore {
  get(key: string): Promise<string | null>
  set(key: string, value: string): Promise<void>
  delete(key: string): Promise<void>
  /** 只返回已存在的键；默认值由 SettingsService 合并。 */
  all(): Promise<Record<string, string>>
}

export interface SaveTempIllustrationInput {
  generationId: string
  sceneIndex: number
  bytes: Uint8Array
  ext: ImageExtension
}

export interface TempIllustration {
  generationId: string
  sceneIndex: number
  fileName: string
  tempPath: string
}

export interface PromotedIllustration {
  storyId: string
  sceneIndex: number
  fileName: string
  path: string
}

export interface SweepOptions {
  repository: StoryRepository
  logger: Logger
}

export interface SweepResult {
  sweptTemp: number
  sweptOrphans: number
  errors: number
}

export interface IllustrationStore {
  /** 写入 `<userData>/tmp/generations/<generationId>/<sceneIndex>.<ext>`。 */
  saveTemp(input: SaveTempIllustrationInput): Promise<TempIllustration>
  /** 把可用临时图移入 `<userData>/illustrations/<storyId>/`；失败回滚已移动文件。 */
  promote(storyId: string, files: TempIllustration[]): Promise<PromotedIllustration[]>
  deleteFinal(storyId: string): Promise<void>
  deleteGeneration(generationId: string): Promise<void>
  /** 仅 main 内部与图片协议使用，绝不经 IPC 返回渲染层。 */
  resolveFinalPath(storyId: string, fileName: string): string
  /** 启动清扫：清空 tmp 与无故事行的孤儿插图目录，失败只记日志。 */
  sweep(options: SweepOptions): Promise<SweepResult>
}

export const SECRET_SETTING_KEYS = ['text.apiKey', 'image.dashscopeApiKey'] as const

export type SecretSettingKey = (typeof SECRET_SETTING_KEYS)[number]

export interface SecretReadResult {
  plaintext: string | null
  configured: boolean
  /** 尾 4 位提示（如 `…ab12`）；未配置或不可读时为空字符串。 */
  hint: string
  warning?: 'unreadable'
}

export interface SecretCipher {
  /** safeStorage 是否可用；不可用时密钥只存内存，退出即失。 */
  isAvailable(): boolean
  /** 返回 `enc:v1:<base64>` 密文；仅在 `isAvailable()` 为 true 时调用。 */
  encrypt(plaintext: string): string
  /** 读取入口：先查会话内存，再解密 `storedValue`；不可读视为未配置。 */
  read(settingKey: SecretSettingKey, storedValue: string | null): SecretReadResult
  /** safeStorage 不可用时的会话内存回退；`null` 清除。 */
  remember(settingKey: SecretSettingKey, plaintext: string | null): void
}

export interface LibraryArchive {
  /** 写临时文件再原子改名；`filePath` 由 main 的对话框决定。 */
  exportToFile(filePath: string): Promise<LibraryExportSummary>
  /** 按 id 合并、逐篇事务、不覆盖；`filePath` 由 main 的对话框决定。 */
  importFromFile(filePath: string): Promise<LibraryImportSummary>
}
