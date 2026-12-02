import { createWriteStream } from 'node:fs'
import { rm, rename } from 'node:fs/promises'
import { extname } from 'node:path'
import { pipeline } from 'node:stream/promises'
import { ZipFile } from 'yazl'
import { ERROR_CODES, serviceError } from '@core/contracts/errors'
import type {
  Clock,
  IllustrationStore,
  LibraryArchive,
  StoryRepository,
} from '@core/contracts/ports'
import type { LibraryExportSummary, LibraryImportSummary } from '@core/contracts/types'
import type { Logger } from '@core/logging/logger'
import {
  APP_VERSION,
  MANIFEST_APP,
  MANIFEST_FORMAT_VERSION,
  type Manifest,
  type ManifestStory,
} from '@core/archive/manifest'
import type { StoryRecordWithIllustrations } from '@core/contracts/types'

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
  const { repository, illustrationStore, clock } = options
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
        throw exportError()
      }
    },

    async importFromFile(): Promise<LibraryImportSummary> {
      throw Object.assign(
        new Error('导入尚未实现'),
        serviceError(ERROR_CODES.internal, '导入尚未实现'),
      )
    },
  }
}
