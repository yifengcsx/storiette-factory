import { readFile, stat } from 'node:fs/promises'
import type { Logger } from '@core/logging/logger'
import type { IllustrationRejection } from './image-url'
import { resolveIllustrationRequest } from './image-url'

export interface IllustrationLoadOptions {
  /** `<userData>/illustrations`；测试注入临时目录。 */
  illustrationsRoot: string
  requestUrl: string
  logger?: Logger
}

export type IllustrationLoadRejection = IllustrationRejection | 'not-found' | 'not-a-file'

export type IllustrationLoadResult =
  { status: 200; contentType: string; bytes: Uint8Array } | { status: 404 }

/**
 * 解析请求 URL 并读取插图字节。
 *
 * 一切非法、越界、缺失、目录请求统一 404，不把绝对路径或存在性细节
 * 带出本函数；日志只记 storyId 与拒绝原因。
 */
export async function loadIllustration(
  options: IllustrationLoadOptions,
): Promise<IllustrationLoadResult> {
  const reject = (reason: IllustrationLoadRejection, storyId?: string): IllustrationLoadResult => {
    options.logger?.warn(
      'image.request.rejected',
      storyId === undefined ? { reason } : { reason, storyId },
    )
    return { status: 404 }
  }

  const resolution = resolveIllustrationRequest(options.illustrationsRoot, options.requestUrl)
  if (!resolution.ok) {
    return reject(resolution.reason, resolution.storyId)
  }
  try {
    // 先确认是普通文件：目录（含名为 `0.png` 的目录）与特殊文件一律 404。
    const stats = await stat(resolution.filePath)
    if (!stats.isFile()) {
      return reject('not-a-file', resolution.storyId)
    }
    const bytes = new Uint8Array(await readFile(resolution.filePath))
    options.logger?.debug('image.request.served', { storyId: resolution.storyId })
    return { status: 200, contentType: resolution.contentType, bytes }
  } catch {
    return reject('not-found', resolution.storyId)
  }
}
