import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, describe, expect, it } from 'vitest'
import type { Logger, LogLevel } from '@core/logging/logger'
import { loadIllustration } from './image-response'

const PNG_BYTES = new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0xbe, 0xef])

interface RecordedLog {
  level: LogLevel
  event: string
  context?: Record<string, unknown>
}

function createRecordingLogger(): { logger: Logger; entries: RecordedLog[] } {
  const entries: RecordedLog[] = []
  const record =
    (level: LogLevel) =>
    (event: string, context?: Record<string, unknown>): void => {
      entries.push({ level, event, context })
    }
  return {
    logger: {
      debug: record('debug'),
      info: record('info'),
      warn: record('warn'),
      error: record('error'),
    },
    entries,
  }
}

const tempRoots: string[] = []

/** 临时 illustrations 目录，绝不用真实用户目录。 */
function makeIllustrationsRoot(): string {
  const root = mkdtempSync(join(tmpdir(), 'storiette-image-protocol-'))
  tempRoots.push(root)
  return root
}

function writeIllustration(
  root: string,
  storyId: string,
  fileName: string,
  bytes: Uint8Array,
): void {
  mkdirSync(join(root, storyId), { recursive: true })
  writeFileSync(join(root, storyId, fileName), bytes)
}

afterEach(() => {
  for (const root of tempRoots.splice(0)) {
    rmSync(root, { recursive: true, force: true })
  }
})

describe('loadIllustration（spec §5.3 合法读取）', () => {
  it('返回插图原始字节与按扩展名的 MIME', async () => {
    const root = makeIllustrationsRoot()
    writeIllustration(root, 'story-1', '0.png', PNG_BYTES)

    const result = await loadIllustration({
      illustrationsRoot: root,
      requestUrl: 'storiette-image://story-1/0.png',
    })

    expect(result).toEqual({ status: 200, contentType: 'image/png', bytes: PNG_BYTES })
  })

  it('几 MB 的插图完整返回，不截断', async () => {
    const root = makeIllustrationsRoot()
    const bytes = new Uint8Array(3 * 1024 * 1024)
    for (let index = 0; index < bytes.length; index += 1) {
      bytes[index] = index % 251
    }
    writeIllustration(root, 'story-1', '0.webp', bytes)

    const result = await loadIllustration({
      illustrationsRoot: root,
      requestUrl: 'storiette-image://story-1/0.webp',
    })

    expect(result).toMatchObject({ status: 200, contentType: 'image/webp' })
    if (result.status === 200) {
      expect(result.bytes.byteLength).toBe(bytes.byteLength)
      expect(result.bytes[1_000_000]).toBe(bytes[1_000_000])
    }
  })
})

describe('loadIllustration（spec §5.3 缺失、越界与目录请求统一 404）', () => {
  it('缺失文件返回 404', async () => {
    const root = makeIllustrationsRoot()

    const result = await loadIllustration({
      illustrationsRoot: root,
      requestUrl: 'storiette-image://story-1/0.png',
    })

    expect(result).toEqual({ status: 404 })
  })

  it('story 目录存在但文件缺失返回 404', async () => {
    const root = makeIllustrationsRoot()
    writeIllustration(root, 'story-1', '0.png', PNG_BYTES)

    const result = await loadIllustration({
      illustrationsRoot: root,
      requestUrl: 'storiette-image://story-1/1.png',
    })

    expect(result).toEqual({ status: 404 })
  })

  it('路径穿越请求返回 404 且不读取根外文件', async () => {
    const root = makeIllustrationsRoot()
    const outside = join(root, '..', 'secret.png')
    writeFileSync(outside, PNG_BYTES)
    const illustrationRoot = join(root, 'illustrations')

    const result = await loadIllustration({
      illustrationsRoot: illustrationRoot,
      requestUrl: 'storiette-image://..%2f..%2fsecret/0.png',
    })

    rmSync(outside, { force: true })
    expect(result).toEqual({ status: 404 })
  })

  it('目录请求返回 404', async () => {
    const root = makeIllustrationsRoot()
    mkdirSync(join(root, 'story-1', '0.png'), { recursive: true })

    const result = await loadIllustration({
      illustrationsRoot: root,
      requestUrl: 'storiette-image://story-1/0.png',
    })

    expect(result).toEqual({ status: 404 })
  })

  it('未知扩展名返回 404', async () => {
    const root = makeIllustrationsRoot()
    writeIllustration(root, 'story-1', '0.gif', PNG_BYTES)

    const result = await loadIllustration({
      illustrationsRoot: root,
      requestUrl: 'storiette-image://story-1/0.gif',
    })

    expect(result).toEqual({ status: 404 })
  })
})

describe('loadIllustration（spec §6.4 日志不含绝对路径）', () => {
  it('成功读取只记录 storyId', async () => {
    const root = makeIllustrationsRoot()
    writeIllustration(root, 'story-1', '0.png', PNG_BYTES)
    const { logger, entries } = createRecordingLogger()

    await loadIllustration({
      illustrationsRoot: root,
      requestUrl: 'storiette-image://story-1/0.png',
      logger,
    })

    expect(entries).toContainEqual({
      level: 'debug',
      event: 'image.request.served',
      context: { storyId: 'story-1' },
    })
    expect(JSON.stringify(entries)).not.toContain(root)
  })

  it('合法形状但文件缺失：记录拒绝原因与 storyId，不含绝对路径', async () => {
    const root = makeIllustrationsRoot()
    const { logger, entries } = createRecordingLogger()

    await loadIllustration({
      illustrationsRoot: root,
      requestUrl: 'storiette-image://story-1/0.png',
      logger,
    })

    expect(entries).toContainEqual({
      level: 'warn',
      event: 'image.request.rejected',
      context: { reason: 'not-found', storyId: 'story-1' },
    })
    expect(JSON.stringify(entries)).not.toContain(root)
  })

  it('目录请求：记录 not-a-file，不含绝对路径', async () => {
    const root = makeIllustrationsRoot()
    mkdirSync(join(root, 'story-1', '0.png'), { recursive: true })
    const { logger, entries } = createRecordingLogger()

    await loadIllustration({
      illustrationsRoot: root,
      requestUrl: 'storiette-image://story-1/0.png',
      logger,
    })

    expect(entries).toContainEqual({
      level: 'warn',
      event: 'image.request.rejected',
      context: { reason: 'not-a-file', storyId: 'story-1' },
    })
    expect(JSON.stringify(entries)).not.toContain(root)
  })

  it('越界 URL：只记录拒绝原因，不记录原始 URL 与绝对路径', async () => {
    const root = makeIllustrationsRoot()
    const { logger, entries } = createRecordingLogger()

    await loadIllustration({
      illustrationsRoot: root,
      requestUrl: 'storiette-image://story-1/..%2f..%2fsecret.png',
      logger,
    })

    expect(entries).toContainEqual({
      level: 'warn',
      event: 'image.request.rejected',
      context: { reason: 'file-name', storyId: 'story-1' },
    })
    const serialized = JSON.stringify(entries)
    expect(serialized).not.toContain(root)
    expect(serialized).not.toContain('secret')
  })
})
