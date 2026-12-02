import { copyFile, mkdir, readdir, rename, rm, stat, unlink, writeFile } from 'node:fs/promises'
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
  /** 测试注入以模拟跨设备 rename；生产默认 `fs.rename`。 */
  rename?: (from: string, to: string) => Promise<void>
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

function invalidStateError(): Error {
  return Object.assign(
    new Error('插图目标目录不可用'),
    serviceError(ERROR_CODES.invalidState, '插图目标目录不可用'),
  )
}

function isEnoent(error: unknown): boolean {
  return (error as { code?: unknown } | null)?.code === 'ENOENT'
}

/** 只取系统错误码入日志，避免把带绝对路径的原始 message 写出去。 */
function errorCode(error: unknown): string {
  const code = (error as { code?: unknown } | null)?.code
  return typeof code === 'string' ? code : 'unknown'
}

export function createIllustrationStore(options: IllustrationStoreOptions): IllustrationStore {
  const { rootDir } = options
  const logger = options.logger ?? NULL_LOGGER
  const renameFile = options.rename ?? rename

  const tempRoot = join(rootDir, 'tmp', 'generations')
  const illustrationsRoot = join(rootDir, 'illustrations')

  const promoteFailure = (storyId: string, error: unknown): Error => {
    logger.error('illustration.promote.failed', { storyId, reason: errorCode(error) })
    return internalError('插图保存失败')
  }

  /** 新故事的成品目录必须不存在、或存在但为空；旧故事文件不得混入。 */
  const ensurePromotionTarget = async (storyId: string, storyDir: string): Promise<void> => {
    const stats = await stat(storyDir).catch((error: unknown) => {
      if (isEnoent(error)) {
        return null
      }
      throw promoteFailure(storyId, error)
    })
    if (stats === null) {
      return
    }
    if (!stats.isDirectory()) {
      throw invalidStateError()
    }
    const entries = await readdir(storyDir).catch((error: unknown) => {
      throw promoteFailure(storyId, error)
    })
    if (entries.length > 0) {
      throw invalidStateError()
    }
  }

  /** 尽力清理已移动的成品文件与故事目录；清理失败只记日志，不掩盖原始异常。 */
  const rollbackPromotion = async (moved: string[], storyDir: string): Promise<void> => {
    for (const target of moved) {
      await rm(target, { force: true }).catch((error: unknown) => {
        logger.warn('illustration.promote.rollback-failed', { reason: errorCode(error) })
      })
    }
    await rm(storyDir, { recursive: true, force: true }).catch((error: unknown) => {
      logger.warn('illustration.promote.rollback-failed', { reason: errorCode(error) })
    })
  }

  /** 先 rename（同盘原子）；跨设备/权限异常时回退 copy+unlink。 */
  const moveFile = async (source: string, target: string): Promise<void> => {
    try {
      await renameFile(source, target)
    } catch {
      await copyFile(source, target)
      await unlink(source)
    }
  }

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

    async promote(storyId: string, files: TempIllustration[]): Promise<PromotedIllustration[]> {
      if (!isSafeSegment(storyId)) {
        throw invalidPathError()
      }
      for (const file of files) {
        if (
          !isSafeSegment(file.generationId) ||
          !isValidSceneIndex(file.sceneIndex) ||
          !isSafeSegment(file.fileName)
        ) {
          throw invalidPathError()
        }
      }
      const sorted = [...files].sort((left, right) => left.sceneIndex - right.sceneIndex)
      const storyDir = join(illustrationsRoot, storyId)
      await ensurePromotionTarget(storyId, storyDir)

      const moved: string[] = []
      try {
        await mkdir(storyDir, { recursive: true })
        for (const file of sorted) {
          const source = join(tempRoot, file.generationId, file.fileName)
          const target = join(storyDir, file.fileName)
          await moveFile(source, target)
          moved.push(target)
        }
      } catch (error) {
        await rollbackPromotion(moved, storyDir)
        throw promoteFailure(storyId, error)
      }

      return sorted.map((file) => ({
        storyId,
        sceneIndex: file.sceneIndex,
        fileName: file.fileName,
        path: join(storyDir, file.fileName),
      }))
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
