/**
 * 导入包条目路径的 zip-slip 防护（22 号票、spec §2.6）。
 *
 * 归档条目名一律按 POSIX `/` 分段；本模块是纯函数，不碰文件系统：
 * 调用方拿到 `null` 必须拒绝该条目，绝不拼接成磁盘路径。
 */

/** 控制字符（含 NUL）；压缩包文件名里出现即视为恶意或损坏。 */
const CONTROL_CHARACTERS = /[\u0000-\u001f\u007f]/

/** 单段路径形状（与插图存储、图片协议的 storyId 校验同口径）。 */
const SAFE_SEGMENT = /^[A-Za-z0-9._-]+$/

const WINDOWS_DRIVE_PREFIX = /^[A-Za-z]:/

/**
 * 校验一个归档条目名并返回可安全拼接的相对路径；不安全时返回 `null`。
 *
 * 拒绝：空名、绝对路径（`/…`、`C:…`）、反斜杠（Windows 分隔符与越界写法）、
 * 含 `.`/`..`/空段的路径，以及控制字符。返回值为原样（入口已排除需规范化的写法）。
 */
export function normalizeArchiveEntryName(name: string): string | null {
  if (name.length === 0) {
    return null
  }
  if (CONTROL_CHARACTERS.test(name)) {
    return null
  }
  if (name.includes('\\') || name.startsWith('/') || WINDOWS_DRIVE_PREFIX.test(name)) {
    return null
  }
  const segments = name.split('/')
  for (const segment of segments) {
    if (!isSafePathSegment(segment)) {
      return null
    }
  }
  return name
}

/**
 * 单个路径段（storyId、插图文件名）是否安全：只允许 `[A-Za-z0-9._-]`，
 * 拒绝空、`.`、`..`、分隔符、盘符与控制字符。
 */
export function isSafePathSegment(value: string): boolean {
  return value.length > 0 && value !== '.' && value !== '..' && SAFE_SEGMENT.test(value)
}
