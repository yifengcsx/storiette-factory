import { readFileSync } from 'node:fs'
import path from 'node:path'

/**
 * 图像 stub 的下载字节（31 号票）。
 *
 * `tests/fixtures/scene-800x600.png` 由 07 号样张 `scene-01.jpg` 经
 * `sips -s format png -Z 800` 缩到 800×600（4:3）生成；不提交 05 号大图与
 * 临时签名 URL，尺寸不参与业务校验，E2E 只关心流程与文件存在。
 */
const FIXTURE_PATH = path.join(process.cwd(), 'tests', 'fixtures', 'scene-800x600.png')

let cached: Buffer | null = null

export function readImageFixture(): Buffer {
  cached ??= readFileSync(FIXTURE_PATH)
  return cached
}

export const IMAGE_FIXTURE_WIDTH = 800
export const IMAGE_FIXTURE_HEIGHT = 600
