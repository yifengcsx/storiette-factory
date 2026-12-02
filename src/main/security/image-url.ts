import { extname, resolve, sep } from 'node:path'
import { STORY_IMAGE_SCHEME } from '@core/contracts/urls'

/** 单段形状：只允许 `[A-Za-z0-9._-]`；空、`.`、`..` 另行拒绝。 */
const SAFE_SEGMENT = /^[A-Za-z0-9._-]+$/

export type IllustrationRejection =
  'scheme' | 'authority' | 'story-id' | 'file-name' | 'extension' | 'outside-root'

export type IllustrationResolution =
  | { ok: true; storyId: string; filePath: string; contentType: string }
  | { ok: false; reason: IllustrationRejection; storyId?: string }

const CONTENT_TYPES: Record<string, string> = {
  png: 'image/png',
  jpg: 'image/jpeg',
  jpeg: 'image/jpeg',
  webp: 'image/webp',
}

function isSafeSegment(value: string): boolean {
  return value !== '.' && value !== '..' && SAFE_SEGMENT.test(value)
}

/** 百分号解码一次；畸形编码（`%zz`、截断的多字节序列）直接判非法。 */
function decodeSegment(raw: string): string | null {
  try {
    return decodeURIComponent(raw)
  } catch {
    return null
  }
}

export function resolveIllustrationRequest(
  illustrationsRoot: string,
  requestUrl: string,
): IllustrationResolution {
  let url: URL
  try {
    url = new URL(requestUrl)
  } catch {
    return { ok: false, reason: 'scheme' }
  }
  if (url.protocol !== `${STORY_IMAGE_SCHEME}:`) {
    return { ok: false, reason: 'scheme' }
  }
  if (url.username !== '' || url.password !== '' || url.port !== '') {
    return { ok: false, reason: 'authority' }
  }

  const storyId = decodeSegment(url.hostname)
  if (storyId === null || !isSafeSegment(storyId)) {
    return { ok: false, reason: 'story-id' }
  }

  const encodedName = url.pathname.slice(1)
  const fileName = encodedName.includes('/') ? null : decodeSegment(encodedName)
  if (fileName === null || !isSafeSegment(fileName)) {
    return { ok: false, reason: 'file-name', storyId }
  }

  const extension = extname(fileName).slice(1).toLowerCase()
  const contentType = CONTENT_TYPES[extension]
  if (contentType === undefined) {
    return { ok: false, reason: 'extension', storyId }
  }

  const root = resolve(illustrationsRoot)
  const filePath = resolve(root, storyId, fileName)
  if (!filePath.startsWith(root + sep)) {
    return { ok: false, reason: 'outside-root', storyId }
  }

  return { ok: true, storyId, filePath, contentType }
}
