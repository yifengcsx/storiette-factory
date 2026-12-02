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
import type { StoryRepository } from '@core/contracts/ports'
import type { Logger, LogLevel } from '@core/logging/logger'
import { createIllustrationStore } from './illustration-store'

const PNG_BYTES = new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0xbe, 0xef])
const WEBP_BYTES = new Uint8Array([0x52, 0x49, 0x46, 0x46, 0x01, 0x02, 0x03, 0x04])

/** sweep 只调用 `exists`；其余方法显式抛错，防止测试无意触碰。 */
function fakeRepository(exists: (storyId: string) => Promise<boolean>): StoryRepository {
  const unused = (): never => {
    throw new Error('unused repository method')
  }
  return {
    exists,
    insertStory: unused,
    list: unused,
    load: unused,
    recent: unused,
    listAllForExport: unused,
  } as unknown as StoryRepository
}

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

describe('IllustrationStore.promote（spec §2.3 成品写入顺序）', () => {
  it('按 sceneIndex 升序移入 illustrations/<storyId>/，字节不变并返回成品路径', async () => {
    const root = makeRoot()
    const store = createIllustrationStore({ rootDir: root })
    const sceneTwo = await store.saveTemp({
      generationId: 'generation-1',
      sceneIndex: 2,
      bytes: PNG_BYTES,
      ext: 'png',
    })
    const sceneZero = await store.saveTemp({
      generationId: 'generation-1',
      sceneIndex: 0,
      bytes: WEBP_BYTES,
      ext: 'webp',
    })

    const promoted = await store.promote('story-1', [sceneTwo, sceneZero])

    const storyDir = join(root, 'illustrations', 'story-1')
    expect(promoted).toEqual([
      {
        storyId: 'story-1',
        sceneIndex: 0,
        fileName: '0.webp',
        path: join('illustrations', 'story-1', '0.webp'),
      },
      {
        storyId: 'story-1',
        sceneIndex: 2,
        fileName: '2.png',
        path: join('illustrations', 'story-1', '2.png'),
      },
    ])
    expect(readdirSync(storyDir).sort()).toEqual(['0.webp', '2.png'])
    expect(Array.from(readFileSync(join(storyDir, '0.webp')))).toEqual(Array.from(WEBP_BYTES))
    expect(Array.from(readFileSync(join(storyDir, '2.png')))).toEqual(Array.from(PNG_BYTES))
    expect(existsSync(join(root, 'tmp', 'generations', 'generation-1', '0.webp'))).toBe(false)
    expect(existsSync(join(root, 'tmp', 'generations', 'generation-1', '2.png'))).toBe(false)
  })

  it('成品目录已有内容时拒绝移动，保留原内容与临时文件', async () => {
    const root = makeRoot()
    const store = createIllustrationStore({ rootDir: root })
    const temp = await store.saveTemp({
      generationId: 'generation-1',
      sceneIndex: 0,
      bytes: PNG_BYTES,
      ext: 'png',
    })
    const storyDir = join(root, 'illustrations', 'story-1')
    mkdirSync(storyDir, { recursive: true })
    writeFileSync(join(storyDir, 'keep.png'), 'old-bytes')

    await expect(store.promote('story-1', [temp])).rejects.toMatchObject({
      code: ERROR_CODES.invalidState,
    })

    expect(readdirSync(storyDir)).toEqual(['keep.png'])
    expect(readFileSync(join(storyDir, 'keep.png'), 'utf8')).toBe('old-bytes')
    expect(existsSync(temp.tempPath)).toBe(true)
  })

  it('成品路径被文件占用时拒绝移动且不删除该文件', async () => {
    const root = makeRoot()
    const store = createIllustrationStore({ rootDir: root })
    const temp = await store.saveTemp({
      generationId: 'generation-1',
      sceneIndex: 0,
      bytes: PNG_BYTES,
      ext: 'png',
    })
    mkdirSync(join(root, 'illustrations'), { recursive: true })
    writeFileSync(join(root, 'illustrations', 'story-1'), 'occupied')

    await expect(store.promote('story-1', [temp])).rejects.toMatchObject({
      code: ERROR_CODES.invalidState,
    })

    expect(readFileSync(join(root, 'illustrations', 'story-1'), 'utf8')).toBe('occupied')
    expect(existsSync(temp.tempPath)).toBe(true)
  })

  it('成品目录已存在但为空时允许写入（新故事重试）', async () => {
    const root = makeRoot()
    const store = createIllustrationStore({ rootDir: root })
    const temp = await store.saveTemp({
      generationId: 'generation-1',
      sceneIndex: 0,
      bytes: PNG_BYTES,
      ext: 'png',
    })
    mkdirSync(join(root, 'illustrations', 'story-1'), { recursive: true })

    const promoted = await store.promote('story-1', [temp])

    expect(promoted.map((file) => file.fileName)).toEqual(['0.png'])
    expect(readdirSync(join(root, 'illustrations', 'story-1'))).toEqual(['0.png'])
  })

  it('移动中途失败时回滚已移动文件与故事目录，不留半成品并收敛为 E_INTERNAL', async () => {
    const root = makeRoot()
    const { logger, entries } = createRecordingLogger()
    const store = createIllustrationStore({ rootDir: root, logger })
    const sceneZero = await store.saveTemp({
      generationId: 'generation-1',
      sceneIndex: 0,
      bytes: PNG_BYTES,
      ext: 'png',
    })
    const sceneOne = await store.saveTemp({
      generationId: 'generation-1',
      sceneIndex: 1,
      bytes: WEBP_BYTES,
      ext: 'webp',
    })
    // 第二个场景的临时文件缺失，移动必然失败。
    rmSync(sceneOne.tempPath)

    await expect(store.promote('story-1', [sceneZero, sceneOne])).rejects.toMatchObject({
      code: ERROR_CODES.internal,
    })

    expect(existsSync(join(root, 'illustrations', 'story-1'))).toBe(false)
    expect(entries.filter((entry) => entry.level === 'error')).toHaveLength(1)
    expect(entries[0]).toMatchObject({
      level: 'error',
      event: 'illustration.promote.failed',
      context: { storyId: 'story-1', reason: 'ENOENT' },
    })
  })

  it('rename 跨设备失败时回退 copy+unlink，字节不变且临时源文件被删除', async () => {
    const root = makeRoot()
    const renameCalls: Array<[string, string]> = []
    const store = createIllustrationStore({
      rootDir: root,
      rename: async (from, to) => {
        renameCalls.push([from, to])
        throw Object.assign(new Error('EXDEV: cross-device link not permitted'), { code: 'EXDEV' })
      },
    })
    const temp = await store.saveTemp({
      generationId: 'generation-1',
      sceneIndex: 0,
      bytes: PNG_BYTES,
      ext: 'png',
    })

    const promoted = await store.promote('story-1', [temp])

    expect(renameCalls).toHaveLength(1)
    expect(promoted[0]?.path).toBe(join('illustrations', 'story-1', '0.png'))
    expect(Array.from(readFileSync(join(root, promoted[0]!.path)))).toEqual(Array.from(PNG_BYTES))
    expect(existsSync(temp.tempPath)).toBe(false)
  })

  it('拒绝非法 storyId 与伪造的临时文件名，不创建成品目录', async () => {
    const root = makeRoot()
    const store = createIllustrationStore({ rootDir: root })
    const temp = await store.saveTemp({
      generationId: 'generation-1',
      sceneIndex: 0,
      bytes: PNG_BYTES,
      ext: 'png',
    })

    for (const storyId of ['', '.', '..', '../escape', 'a/b', 'a\\b', '/absolute']) {
      await expect(store.promote(storyId, [temp])).rejects.toMatchObject({
        code: ERROR_CODES.invalidInput,
      })
    }
    expect(existsSync(join(root, 'illustrations'))).toBe(false)

    for (const fileName of [
      '',
      '.',
      '..',
      '../escape.png',
      'a/b.png',
      'a\\b.png',
      '/abs.png',
      'bad\n.png',
    ]) {
      await expect(store.promote('story-1', [{ ...temp, fileName }])).rejects.toMatchObject({
        code: ERROR_CODES.invalidInput,
      })
    }
    expect(existsSync(join(root, 'illustrations'))).toBe(false)
    expect(existsSync(temp.tempPath)).toBe(true)
  })
})

describe('IllustrationStore 删除与成品路径', () => {
  it('deleteFinal 递归删除故事目录且幂等，不删除 illustrations 根', async () => {
    const root = makeRoot()
    const store = createIllustrationStore({ rootDir: root })
    const storyDir = join(root, 'illustrations', 'story-1')
    mkdirSync(join(storyDir, 'nested'), { recursive: true })
    writeFileSync(join(storyDir, '0.png'), 'first')
    writeFileSync(join(storyDir, 'nested', '1.png'), 'second')

    await store.deleteFinal('story-1')

    expect(existsSync(storyDir)).toBe(false)
    expect(existsSync(join(root, 'illustrations'))).toBe(true)
    await expect(store.deleteFinal('story-1')).resolves.toBeUndefined()
    await expect(store.deleteFinal('never-created')).resolves.toBeUndefined()
  })

  it('deleteGeneration 递归删除会话临时目录且幂等，不影响其他会话', async () => {
    const root = makeRoot()
    const store = createIllustrationStore({ rootDir: root })
    const generationDir = join(root, 'tmp', 'generations', 'generation-1')
    mkdirSync(join(generationDir, 'nested'), { recursive: true })
    writeFileSync(join(generationDir, 'nested', '0.png'), 'bytes')
    const otherDir = join(root, 'tmp', 'generations', 'generation-2')
    mkdirSync(otherDir, { recursive: true })

    await store.deleteGeneration('generation-1')

    expect(existsSync(generationDir)).toBe(false)
    expect(existsSync(otherDir)).toBe(true)
    await expect(store.deleteGeneration('generation-1')).resolves.toBeUndefined()
    await expect(store.deleteGeneration('never-created')).resolves.toBeUndefined()
  })

  it('删除与成品路径解析拒绝非法 id，不触碰文件系统', async () => {
    const root = makeRoot()
    const store = createIllustrationStore({ rootDir: root })
    const sentinel = join(root, 'illustrations', 'story-1', '0.png')
    mkdirSync(join(root, 'illustrations', 'story-1'), { recursive: true })
    writeFileSync(sentinel, 'keep')

    for (const storyId of ['', '.', '..', '../escape', 'a/b', 'a\\b', '/absolute']) {
      await expect(store.deleteFinal(storyId)).rejects.toMatchObject({
        code: ERROR_CODES.invalidInput,
      })
      await expect(store.deleteGeneration(storyId)).rejects.toMatchObject({
        code: ERROR_CODES.invalidInput,
      })
      expect(() => store.resolveFinalPath(storyId, '0.png')).toThrow(
        expect.objectContaining({ code: ERROR_CODES.invalidInput }),
      )
    }

    for (const fileName of [
      '',
      '.',
      '..',
      '../0.png',
      'a/b.png',
      'a\\b.png',
      '/0.png',
      'bad\n.png',
    ]) {
      expect(() => store.resolveFinalPath('story-1', fileName)).toThrow(
        expect.objectContaining({ code: ERROR_CODES.invalidInput }),
      )
    }

    expect(existsSync(sentinel)).toBe(true)
  })
})

describe('IllustrationStore.sweep（启动清扫，spec §2.3）', () => {
  it('清空启动时已存在的 tmp/generations 子目录并计数；目录缺失视为成功', async () => {
    const root = makeRoot()
    const store = createIllustrationStore({ rootDir: root })
    mkdirSync(join(root, 'tmp', 'generations', 'generation-1', 'nested'), { recursive: true })
    writeFileSync(join(root, 'tmp', 'generations', 'generation-1', 'nested', '0.png'), 'stale')
    mkdirSync(join(root, 'tmp', 'generations', 'generation-2'), { recursive: true })
    const { logger } = createRecordingLogger()
    const repository = fakeRepository(async () => false)

    const result = await store.sweep({ repository, logger })

    expect(result).toEqual({ sweptTemp: 2, sweptOrphans: 0, errors: 0 })
    expect(readdirSync(join(root, 'tmp', 'generations'))).toEqual([])

    const again = await store.sweep({ repository, logger })
    expect(again).toEqual({ sweptTemp: 0, sweptOrphans: 0, errors: 0 })

    const freshStore = createIllustrationStore({ rootDir: makeRoot() })
    await expect(freshStore.sweep({ repository, logger })).resolves.toEqual({
      sweptTemp: 0,
      sweptOrphans: 0,
      errors: 0,
    })
  })

  it('删除孤儿与形状非法的插图目录，保留有故事行的目录与 illustrations 根', async () => {
    const root = makeRoot()
    const store = createIllustrationStore({ rootDir: root })
    const illustrationsRoot = join(root, 'illustrations')
    for (const name of ['known-story', 'orphan-story', 'bad name', '故事']) {
      mkdirSync(join(illustrationsRoot, name), { recursive: true })
      writeFileSync(join(illustrationsRoot, name, '0.png'), name)
    }
    const queried: string[] = []
    const repository = fakeRepository(async (storyId) => {
      queried.push(storyId)
      return storyId === 'known-story'
    })
    const { logger, entries } = createRecordingLogger()

    const result = await store.sweep({ repository, logger })

    expect(result).toEqual({ sweptTemp: 0, sweptOrphans: 3, errors: 0 })
    expect(readdirSync(illustrationsRoot)).toEqual(['known-story'])
    expect(readFileSync(join(illustrationsRoot, 'known-story', '0.png'), 'utf8')).toBe(
      'known-story',
    )
    expect(queried.sort()).toEqual(['known-story', 'orphan-story'])
    expect(entries.filter((entry) => entry.level === 'error')).toEqual([])
  })

  it('单个目录查询失败只记日志并继续，无法判定归属的目录保留', async () => {
    const root = makeRoot()
    const store = createIllustrationStore({ rootDir: root })
    mkdirSync(join(root, 'illustrations', 'boom'), { recursive: true })
    mkdirSync(join(root, 'illustrations', 'orphan'), { recursive: true })
    const repository = fakeRepository(async (storyId) => {
      if (storyId === 'boom') {
        throw Object.assign(new Error('db locked'), { code: 'SQLITE_BUSY' })
      }
      return false
    })
    const { logger, entries } = createRecordingLogger()

    const result = await store.sweep({ repository, logger })

    expect(result).toEqual({ sweptTemp: 0, sweptOrphans: 1, errors: 1 })
    expect(existsSync(join(root, 'illustrations', 'boom'))).toBe(true)
    expect(existsSync(join(root, 'illustrations', 'orphan'))).toBe(false)
    expect(entries).toHaveLength(1)
    expect(entries[0]).toMatchObject({
      level: 'error',
      event: 'illustration.sweep.orphan-check-failed',
      context: { storyId: 'boom' },
    })
  })

  it('临时目录扫描失败不抛出，记日志后继续清扫孤儿插图', async () => {
    const root = makeRoot()
    const store = createIllustrationStore({ rootDir: root })
    mkdirSync(join(root, 'tmp'), { recursive: true })
    writeFileSync(join(root, 'tmp', 'generations'), 'not-a-directory')
    mkdirSync(join(root, 'illustrations', 'orphan'), { recursive: true })
    const repository = fakeRepository(async () => false)
    const { logger, entries } = createRecordingLogger()

    const result = await store.sweep({ repository, logger })

    expect(result).toEqual({ sweptTemp: 0, sweptOrphans: 1, errors: 1 })
    expect(entries).toHaveLength(1)
    expect(entries[0]).toMatchObject({
      level: 'error',
      event: 'illustration.sweep.temp-scan-failed',
    })
    expect(existsSync(join(root, 'tmp', 'generations'))).toBe(true)
  })

  it('插图目录扫描失败不抛出，返回错误计数且不删除该路径', async () => {
    const root = makeRoot()
    const store = createIllustrationStore({ rootDir: root })
    writeFileSync(join(root, 'illustrations'), 'not-a-directory')
    const repository = fakeRepository(async () => false)
    const { logger, entries } = createRecordingLogger()

    const result = await store.sweep({ repository, logger })

    expect(result).toEqual({ sweptTemp: 0, sweptOrphans: 0, errors: 1 })
    expect(entries[0]).toMatchObject({
      level: 'error',
      event: 'illustration.sweep.orphan-scan-failed',
    })
    expect(readFileSync(join(root, 'illustrations'), 'utf8')).toBe('not-a-directory')
  })

  it('清扫只处理启动快照：清扫期间新建的会话临时目录不会被删除', async () => {
    const root = makeRoot()
    const store = createIllustrationStore({ rootDir: root })
    const generationsRoot = join(root, 'tmp', 'generations')
    mkdirSync(join(generationsRoot, 'old-session', 'nested'), { recursive: true })
    mkdirSync(join(root, 'illustrations', 'known'), { recursive: true })

    let releaseExists: () => void = () => {}
    const gate = new Promise<void>((resolve) => {
      releaseExists = resolve
    })
    let signalExistsCalled: () => void = () => {}
    const existsCalled = new Promise<void>((resolve) => {
      signalExistsCalled = resolve
    })
    const repository = fakeRepository(async () => {
      signalExistsCalled()
      await gate
      return true
    })
    const { logger } = createRecordingLogger()

    const sweeping = store.sweep({ repository, logger })
    await existsCalled
    // 此时 tmp 快照已处理完；模拟并发会话在清扫中途创建新目录。
    mkdirSync(join(generationsRoot, 'new-session'))
    releaseExists()

    const result = await sweeping

    expect(result).toEqual({ sweptTemp: 1, sweptOrphans: 0, errors: 0 })
    expect(existsSync(join(generationsRoot, 'old-session'))).toBe(false)
    expect(existsSync(join(generationsRoot, 'new-session'))).toBe(true)
  })
})
