import {
  existsSync,
  mkdirSync,
  mkdtempSync,
  readdirSync,
  readFileSync,
  rmSync,
  writeFileSync,
} from 'node:fs'
import { tmpdir } from 'node:os'
import { isAbsolute, join } from 'node:path'
import { afterEach, describe, expect, it } from 'vitest'
import { ERROR_CODES } from '@core/contracts/errors'
import type { Logger, LogLevel } from '@core/logging/logger'
import { createIllustrationStore } from './illustration-store'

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

function makeRoot(): string {
  const root = mkdtempSync(join(tmpdir(), 'storiette-illustrations-'))
  tempRoots.push(root)
  return root
}

afterEach(() => {
  for (const root of tempRoots.splice(0)) {
    rmSync(root, { recursive: true, force: true })
  }
})

describe('IllustrationStore.saveTemp（spec §2.3 临时文件）', () => {
  it('写入 <root>/tmp/generations/<generationId>/<sceneIndex>.<ext> 原始字节并返回描述符', async () => {
    const root = makeRoot()
    const store = createIllustrationStore({ rootDir: root })

    const temp = await store.saveTemp({
      generationId: 'generation-1',
      sceneIndex: 2,
      bytes: PNG_BYTES,
      ext: 'png',
    })

    const expectedPath = join(root, 'tmp', 'generations', 'generation-1', '2.png')
    expect(temp).toEqual({
      generationId: 'generation-1',
      sceneIndex: 2,
      fileName: '2.png',
      tempPath: expectedPath,
    })
    expect(isAbsolute(temp.tempPath)).toBe(true)
    expect(existsSync(expectedPath)).toBe(true)
    expect(Array.from(readFileSync(expectedPath))).toEqual(Array.from(PNG_BYTES))
  })

  it('同一场景重复保存按覆盖处理：目录只留一份且内容为最后一次写入', async () => {
    const root = makeRoot()
    const store = createIllustrationStore({ rootDir: root })
    const secondBytes = new Uint8Array([1, 2, 3, 4, 5])

    await store.saveTemp({
      generationId: 'generation-1',
      sceneIndex: 0,
      bytes: PNG_BYTES,
      ext: 'png',
    })
    const temp = await store.saveTemp({
      generationId: 'generation-1',
      sceneIndex: 0,
      bytes: secondBytes,
      ext: 'png',
    })

    const generationDir = join(root, 'tmp', 'generations', 'generation-1')
    expect(readdirSync(generationDir)).toEqual(['0.png'])
    expect(Array.from(readFileSync(temp.tempPath))).toEqual(Array.from(secondBytes))
  })

  it('扩展名允许带前导点与大小写差异，文件名规范化为裸小写扩展名', async () => {
    const root = makeRoot()
    const store = createIllustrationStore({ rootDir: root })

    const temp = await store.saveTemp({
      generationId: 'generation-1',
      sceneIndex: 1,
      bytes: PNG_BYTES,
      ext: '.WEBP' as never,
    })

    expect(temp.fileName).toBe('1.webp')
    expect(existsSync(join(root, 'tmp', 'generations', 'generation-1', '1.webp'))).toBe(true)
  })

  it('拒绝非法 generationId、场景序号与扩展名，且不写任何文件', async () => {
    const root = makeRoot()
    const store = createIllustrationStore({ rootDir: root })

    const badGenerationIds = [
      '',
      '.',
      '..',
      '../escape',
      'a/b',
      'a\\b',
      '/absolute',
      'nul\u0000byte',
      'line\nbreak',
    ]
    for (const generationId of badGenerationIds) {
      await expect(
        store.saveTemp({ generationId, sceneIndex: 0, bytes: PNG_BYTES, ext: 'png' }),
      ).rejects.toMatchObject({ code: ERROR_CODES.invalidInput })
    }

    for (const sceneIndex of [-1, 1.5, Number.NaN]) {
      await expect(
        store.saveTemp({ generationId: 'generation-1', sceneIndex, bytes: PNG_BYTES, ext: 'png' }),
      ).rejects.toMatchObject({ code: ERROR_CODES.invalidInput })
    }

    for (const ext of ['gif', '', '.', 'png.jpg', 'jpeg']) {
      await expect(
        store.saveTemp({
          generationId: 'generation-1',
          sceneIndex: 0,
          bytes: PNG_BYTES,
          ext: ext as never,
        }),
      ).rejects.toMatchObject({ code: ERROR_CODES.invalidInput })
    }

    expect(existsSync(join(root, 'tmp'))).toBe(false)
  })

  it('写盘失败收敛为 E_INTERNAL 并记日志，不向调用方泄露原始异常', async () => {
    const root = makeRoot()
    const { logger, entries } = createRecordingLogger()
    const store = createIllustrationStore({ rootDir: root, logger })
    mkdirSync(join(root, 'tmp'), { recursive: true })
    // 用同名文件占住临时根目录，让 mkdir 失败（ENOTDIR）。
    writeFileSync(join(root, 'tmp', 'generations'), 'blocked')

    await expect(
      store.saveTemp({ generationId: 'generation-1', sceneIndex: 0, bytes: PNG_BYTES, ext: 'png' }),
    ).rejects.toMatchObject({ code: ERROR_CODES.internal })

    expect(entries).toHaveLength(1)
    expect(entries[0]).toMatchObject({ level: 'error', event: 'illustration.temp.write-failed' })
    expect(entries[0]?.context?.['generationId']).toBe('generation-1')
    expect(entries[0]?.context?.['sceneIndex']).toBe(0)
  })
})
