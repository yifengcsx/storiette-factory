import { mkdir, writeFile } from 'node:fs/promises'
import { join } from 'node:path'
import { ERROR_CODES, serviceError } from '@core/contracts/errors'
import type {
  IllustrationStore,
  PromotedIllustration,
  SaveTempIllustrationInput,
  SweepOptions,
  SweepResult,
  TempIllustration,
} from '@core/contracts/ports'
import type { ImageExtension } from '@core/contracts/types'
import type { Logger } from '@core/logging/logger'

export interface IllustrationStoreOptions {
  /** 应用数据根；生产为 `app.getPath('userData')`，测试注入临时目录。 */
  rootDir: string
  logger?: Logger
}

const NULL_LOGGER: Logger = {
  debug: () => {},
  info: () => {},
  warn: () => {},
  error: () => {},
}

const ALLOWED_EXTENSIONS: readonly ImageExtension[] = ['png', 'jpg', 'webp']

/**
 * 单段路径形状（与 25 号协议的 storyId 校验同口径）：只允许
 * `[A-Za-z0-9._-]`，拒绝空、`.`、`..`、绝对路径、路径分隔符与控制字符。
 */
const SAFE_SEGMENT = /^[A-Za-z0-9._-]+$/

function isSafeSegment(value: string): boolean {
  return value.length > 0 && value !== '.' && value !== '..' && SAFE_SEGMENT.test(value)
}

function isValidSceneIndex(value: number): boolean {
  return Number.isInteger(value) && value >= 0
}

/** 只接受裸形式或带一个前导点的扩展名；大小写不敏感，返回小写裸形式。 */
function normalizeExtension(ext: string): ImageExtension | null {
  const bare = ext.startsWith('.') ? ext.slice(1) : ext
  const lower = bare.toLowerCase()
  return (ALLOWED_EXTENSIONS as readonly string[]).includes(lower)
    ? (lower as ImageExtension)
    : null
}

function invalidPathError(): Error {
  return Object.assign(
    new Error('插图路径非法'),
    serviceError(ERROR_CODES.invalidInput, '插图路径非法'),
  )
}

function internalError(message: string): Error {
  return Object.assign(new Error(message), serviceError(ERROR_CODES.internal, message))
}

/** 只取系统错误码入日志，避免把带绝对路径的原始 message 写出去。 */
function errorCode(error: unknown): string {
  const code = (error as { code?: unknown } | null)?.code
  return typeof code === 'string' ? code : 'unknown'
}

export function createIllustrationStore(options: IllustrationStoreOptions): IllustrationStore {
  const { rootDir } = options
  const logger = options.logger ?? NULL_LOGGER

  const tempRoot = join(rootDir, 'tmp', 'generations')

  return {
    /**
     * 同一 `generationId` + `sceneIndex` 重复保存按**覆盖**处理：重试同一场景时
     * 直接截断旧文件，目录里只留一份，避免误用上一次 attempt 的旧图。
     */
    async saveTemp(input: SaveTempIllustrationInput): Promise<TempIllustration> {
      const ext = normalizeExtension(input.ext)
      if (!isSafeSegment(input.generationId) || !isValidSceneIndex(input.sceneIndex) || !ext) {
        throw invalidPathError()
      }
      const dir = join(tempRoot, input.generationId)
      const fileName = `${input.sceneIndex}.${ext}`
      const tempPath = join(dir, fileName)
      try {
        await mkdir(dir, { recursive: true })
        await writeFile(tempPath, input.bytes)
      } catch (error) {
        logger.error('illustration.temp.write-failed', {
          generationId: input.generationId,
          sceneIndex: input.sceneIndex,
          reason: errorCode(error),
        })
        throw internalError('插图写入失败')
      }
      return { generationId: input.generationId, sceneIndex: input.sceneIndex, fileName, tempPath }
    },

    async promote(_storyId: string, _files: TempIllustration[]): Promise<PromotedIllustration[]> {
      throw new Error('not implemented')
    },

    async deleteFinal(_storyId: string): Promise<void> {
      throw new Error('not implemented')
    },

    async deleteGeneration(_generationId: string): Promise<void> {
      throw new Error('not implemented')
    },

    resolveFinalPath(_storyId: string, _fileName: string): string {
      throw new Error('not implemented')
    },

    async sweep(_options: SweepOptions): Promise<SweepResult> {
      throw new Error('not implemented')
    },
  }
}
