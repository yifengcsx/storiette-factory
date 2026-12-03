import { randomUUID } from 'node:crypto'
import { createWriteStream, existsSync } from 'node:fs'
import { copyFile, mkdir, rm, rename, stat } from 'node:fs/promises'
import { dirname, extname, join } from 'node:path'
import { pipeline } from 'node:stream/promises'
import type { Readable } from 'node:stream'
import { ZipFile } from 'yazl'
import { open as openZipArchive, type Entry as ZipEntry, type ZipFile as ZipReader } from 'yauzl'
import { ERROR_CODES, serviceError } from '@core/contracts/errors'
import type {
  Clock,
  IllustrationStore,
  LibraryArchive,
  StoryRepository,
} from '@core/contracts/ports'
import type {
  LibraryExportSummary,
  LibraryImportSummary,
  StoryIllustration,
  StoryRecord,
  StoryRecordWithIllustrations,
} from '@core/contracts/types'
import type { Logger } from '@core/logging/logger'
import {
  APP_VERSION,
  MANIFEST_APP,
  MANIFEST_FORMAT_VERSION,
  parseManifest,
  parseManifestStory,
  type Manifest,
  type ManifestStory,
  type ParsedIllustration,
} from '@core/archive/manifest'
import { normalizeArchiveEntryName } from '@core/archive/path-safety'

export interface ZipLibraryArchiveOptions {
  /** 应用数据根；生产为 `app.getPath('userData')`，测试注入临时目录。 */
  rootDir: string
  repository: StoryRepository
  illustrationStore: IllustrationStore
  clock: Clock
  logger?: Logger
}

const NULL_LOGGER: Logger = {
  debug: () => {},
  info: () => {},
  warn: () => {},
  error: () => {},
}

/** 只取系统错误码入日志，避免把带绝对路径的原始 message 写出去。 */
function errorCode(error: unknown): string {
  const code = (error as { code?: unknown } | null)?.code
  return typeof code === 'string' ? code : 'unknown'
}

function exportError(): Error {
  return Object.assign(
    new Error('导出故事库失败'),
    serviceError(ERROR_CODES.exportIo, '导出故事库失败'),
  )
}

function importFormatError(message = '导入包格式损坏'): Error {
  return Object.assign(new Error(message), serviceError(ERROR_CODES.importFormat, message))
}

function importVersionError(): Error {
  const message = '导入包版本高于当前应用支持的版本'
  return Object.assign(new Error(message), serviceError(ERROR_CODES.importVersion, message))
}

function importIoError(message = '读取导入包失败'): Error {
  return Object.assign(new Error(message), serviceError(ERROR_CODES.importIo, message))
}

/** 单篇失败原因（进 warnings）：中文短句，不含绝对路径。 */
function storyFailure(message: string): Error {
  return Object.assign(new Error(message), serviceError(ERROR_CODES.importIo, message))
}

/** 已是本模块错误或 DB 错误原样上抛；其余 fs 错误 → IO，解析错误 → FORMAT。 */
const PASS_THROUGH_CODES: ReadonlySet<string> = new Set([
  ERROR_CODES.importFormat,
  ERROR_CODES.importVersion,
  ERROR_CODES.importIo,
  ERROR_CODES.db,
])

function toImportFailure(error: unknown): Error {
  const code = errorCode(error)
  if (PASS_THROUGH_CODES.has(code)) {
    return error as Error
  }
  return code.startsWith('E') ? importIoError() : importFormatError()
}

function describeStoryFailure(error: unknown): string {
  if (error instanceof Error && error.message.length > 0) {
    return error.message
  }
  return '未知错误'
}

function isRecordLike(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value)
}

function openEntryStream(zipFile: ZipReader, entry: ZipEntry): Promise<Readable> {
  return new Promise((resolve, reject) => {
    zipFile.openReadStream(entry, (error, stream) => {
      if (error !== null) {
        reject(error)
        return
      }
      resolve(stream)
    })
  })
}

async function readEntryBuffer(zipFile: ZipReader, entry: ZipEntry): Promise<Buffer> {
  const stream = await openEntryStream(zipFile, entry)
  const chunks: Buffer[] = []
  for await (const chunk of stream) {
    chunks.push(chunk as Buffer)
  }
  return Buffer.concat(chunks)
}

async function writeEntryToFile(
  zipFile: ZipReader,
  entry: ZipEntry,
  targetPath: string,
): Promise<void> {
  const stream = await openEntryStream(zipFile, entry)
  await pipeline(stream, createWriteStream(targetPath))
}

/**
 * 解包到临时目录（逐条目流式复制），返回 `manifest.json` 的原始字节。
 *
 * 每个条目先过 path-safety：任一条目越界即整包拒绝（`E_IMPORT_FORMAT`），
 * 已写出的条目只在临时目录内，由调用方删除。
 */
function extractArchive(zipPath: string, tempDir: string): Promise<Buffer | null> {
  return new Promise((resolve, reject) => {
    openZipArchive(zipPath, { lazyEntries: true }, (openError, zipFile) => {
      if (openError !== null || !zipFile) {
        reject(openError ?? importFormatError())
        return
      }

      let manifest: Buffer | null = null
      let settled = false
      const fail = (error: unknown): void => {
        if (settled) {
          return
        }
        settled = true
        zipFile.close()
        reject(error)
      }
      const next = (): void => {
        if (!settled) {
          zipFile.readEntry()
        }
      }

      zipFile.on('error', fail)
      zipFile.on('end', () => {
        if (settled) {
          return
        }
        settled = true
        resolve(manifest)
      })
      zipFile.on('entry', (entry) => {
        if (settled) {
          return
        }
        if (entry.fileName.endsWith('/')) {
          next()
          return
        }
        const name = normalizeArchiveEntryName(entry.fileName)
        if (name === null) {
          fail(importFormatError('导入包条目路径非法'))
          return
        }
        if (name === 'manifest.json') {
          readEntryBuffer(zipFile, entry)
            .then((buffer) => {
              manifest = buffer
              next()
            })
            .catch(fail)
          return
        }
        // 只解出 images/；其余未知条目忽略，不写盘。
        if (!name.startsWith('images/')) {
          next()
          return
        }
        const targetPath = join(tempDir, ...name.split('/'))
        mkdir(dirname(targetPath), { recursive: true })
          .then(() => writeEntryToFile(zipFile, entry, targetPath))
          .then(next)
          .catch(fail)
      })
      zipFile.readEntry()
    })
  })
}

/**
 * 默认保存文件名（spec §2.6）：本机时区的 `YYYYMMDD`。
 * 纯函数；调用方传入注入 Clock 的 `now()`，保存框只负责确认覆盖。
 */
export function defaultLibraryFileName(now: Date): string {
  const year = now.getFullYear()
  const month = String(now.getMonth() + 1).padStart(2, '0')
  const day = String(now.getDate()).padStart(2, '0')
  return `storiette-library-${year}${month}${day}.zip`
}

function toManifestStory({ story, illustrations }: StoryRecordWithIllustrations): ManifestStory {
  return {
    id: story.id,
    created_at: story.createdAt,
    age_band: story.ageBand,
    mode: story.mode,
    inspiration: story.inspiration,
    seed:
      story.seed === null
        ? null
        : {
            main_tag: story.seed.mainTag,
            character: story.seed.character,
            scene: story.seed.scene,
            object: story.seed.object,
          },
    title: story.title,
    one_liner: story.oneLiner,
    paragraphs: story.paragraphs,
    visual_anchor: story.visualAnchor,
    main_tag: story.mainTag,
    sub_tags: story.subTags,
    ending_form: story.endingForm,
    word_count: story.wordCount,
    // 仅在有方向时写出；旧应用忽略未知字段，格式版本保持 1（spec §4）。
    ...(story.preferredTags === null ? {} : { preferred_tags: [...story.preferredTags] }),
    text_model: story.textModel,
    image_model: story.imageModel,
    prompt_version: story.promptVersion,
    // 自检只作诊断原样携带（spec §2.6）。
    self_check: story.selfCheck,
    illustrations: illustrations.map((illustration) => ({
      scene_index: illustration.sceneIndex,
      after_paragraph: illustration.afterParagraph,
      description: illustration.description,
      file: `images/${story.id}/${illustration.sceneIndex}${extname(illustration.fileName)}`,
    })),
  }
}

/**
 * `LibraryArchive` 的 ZIP 实现（spec §2.6、22 号票）。
 *
 * 导出：`manifest.json` + `images/<storyId>/<sceneIndex>.<ext>`，先写 `.tmp` 再原子改名；
 * 只读故事库与插图文件，不触碰设置与密钥。
 */
export function createZipLibraryArchive(options: ZipLibraryArchiveOptions): LibraryArchive {
  const { rootDir, repository, illustrationStore, clock } = options
  const logger = options.logger ?? NULL_LOGGER

  return {
    async exportToFile(filePath: string): Promise<LibraryExportSummary> {
      const tempPath = `${filePath}.tmp`
      try {
        const records = await repository.listAllForExport()
        const manifest: Manifest = {
          format_version: MANIFEST_FORMAT_VERSION,
          app: MANIFEST_APP,
          app_version: APP_VERSION,
          exported_at: clock.now().toISOString(),
          stories: records.map(toManifestStory),
        }

        const zip = new ZipFile()
        zip.addBuffer(Buffer.from(JSON.stringify(manifest, null, 2), 'utf8'), 'manifest.json')
        let illustrationCount = 0
        for (const { story, illustrations } of records) {
          for (const illustration of illustrations) {
            zip.addFile(
              illustrationStore.resolveFinalPath(story.id, illustration.fileName),
              `images/${story.id}/${illustration.sceneIndex}${extname(illustration.fileName)}`,
            )
            illustrationCount += 1
          }
        }

        // yazl 把读文件失败发到 ZipFile 的 error 事件；与写盘流水线竞速，先败者取消。
        const output = createWriteStream(tempPath)
        const written = pipeline(zip.outputStream, output)
        written.catch(() => {})
        const zipFailure = new Promise<never>((_, reject) => {
          zip.on('error', reject)
        })
        zip.end()
        try {
          await Promise.race([written, zipFailure])
        } catch (error) {
          output.destroy()
          throw error
        }

        await rename(tempPath, filePath)
        return { storyCount: records.length, illustrationCount }
      } catch (error) {
        await rm(tempPath, { force: true }).catch(() => {})
        logger.error('archive.export.failed', { reason: errorCode(error) })
        // spec §6.2：导出通道同时列 E_DB / E_EXPORT_IO；仓储读取失败保留 E_DB，
        // 只有打包/写盘失败才是 E_EXPORT_IO。
        if (errorCode(error) === ERROR_CODES.db) {
          throw error
        }
        throw exportError()
      }
    },

    async importFromFile(filePath: string): Promise<LibraryImportSummary> {
      const tempDir = join(rootDir, 'tmp', `import-${randomUUID()}`)
      try {
        await mkdir(tempDir, { recursive: true })
        const manifestBuffer = await extractArchive(filePath, tempDir)
        if (manifestBuffer === null) {
          throw importFormatError('导入包缺少 manifest.json')
        }
        let json: unknown
        try {
          json = JSON.parse(manifestBuffer.toString('utf8'))
        } catch {
          throw importFormatError('manifest.json 不是合法 JSON')
        }
        const parsedManifest = parseManifest(json)
        if (!parsedManifest.ok) {
          throw parsedManifest.error === 'version'
            ? importVersionError()
            : importFormatError('导入包清单信息非法')
        }

        /**
         * 逐篇：复制插图到成品目录 → 事务插入；任一步失败回滚该篇的已复制文件。
         * 目录在导入前已存在时不删目录本身，只删本次复制的文件。
         */
        const copyAndInsert = async (
          story: StoryRecord,
          illustrations: ParsedIllustration[],
        ): Promise<void> => {
          const storyDir = join(rootDir, 'illustrations', story.id)
          const dirExisted = existsSync(storyDir)
          const copied: string[] = []
          try {
            for (const illustration of illustrations) {
              const source = join(tempDir, 'images', story.id, illustration.fileName)
              const present = await stat(source).then(
                () => true,
                () => false,
              )
              if (!present) {
                throw storyFailure(`插图文件缺失：${illustration.fileName}`)
              }
              await mkdir(storyDir, { recursive: true })
              const target = illustrationStore.resolveFinalPath(story.id, illustration.fileName)
              try {
                await copyFile(source, target)
              } catch {
                throw storyFailure('插图文件写入失败')
              }
              copied.push(target)
            }
            const rows: StoryIllustration[] = illustrations.map((illustration) => ({
              storyId: story.id,
              sceneIndex: illustration.sceneIndex,
              afterParagraph: illustration.afterParagraph,
              description: illustration.description,
              fileName: illustration.fileName,
            }))
            await repository.insertStory(story, rows)
          } catch (error) {
            for (const file of copied) {
              await rm(file, { force: true }).catch((cleanupError: unknown) => {
                logger.warn('archive.import.rollback-failed', { reason: errorCode(cleanupError) })
              })
            }
            if (!dirExisted) {
              await rm(storyDir, { recursive: true, force: true }).catch(
                (cleanupError: unknown) => {
                  logger.warn('archive.import.rollback-failed', { reason: errorCode(cleanupError) })
                },
              )
            }
            throw error
          }
        }

        const summary: LibraryImportSummary = { imported: 0, skipped: 0, failed: 0, warnings: [] }
        for (const [index, raw] of parsedManifest.stories.entries()) {
          const rawId = isRecordLike(raw) && typeof raw['id'] === 'string' ? raw['id'] : null
          const label = rawId ?? `第 ${index + 1} 篇`
          if (rawId !== null && (await repository.exists(rawId))) {
            summary.skipped += 1
            continue
          }
          const parsedStory = parseManifestStory(raw)
          if (!parsedStory.ok) {
            summary.failed += 1
            summary.warnings.push(`${label}：${parsedStory.reason}`)
            continue
          }
          try {
            await copyAndInsert(parsedStory.story, parsedStory.illustrations)
            summary.imported += 1
          } catch (error) {
            summary.failed += 1
            summary.warnings.push(`${label}：${describeStoryFailure(error)}`)
          }
        }
        return summary
      } catch (error) {
        const failure = toImportFailure(error)
        logger.error('archive.import.failed', { reason: errorCode(error) })
        throw failure
      } finally {
        await rm(tempDir, { recursive: true, force: true }).catch((cleanupError: unknown) => {
          logger.warn('archive.import.cleanup-failed', { reason: errorCode(cleanupError) })
        })
      }
    },
  }
}
