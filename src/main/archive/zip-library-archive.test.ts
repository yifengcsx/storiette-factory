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
import { dirname, join } from 'node:path'
import type Database from 'better-sqlite3'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { ZipFile } from 'yazl'
import yauzl from 'yauzl'
import { ERROR_CODES, serviceError } from '@core/contracts/errors'
import type { Clock, StoryRepository } from '@core/contracts/ports'
import type { StoryIllustration, StoryRecord } from '@core/contracts/types'
import { runMigrations } from '../db/migrations'
import { openDatabase } from '../db/open-database'
import { createSettingsStore } from '../repositories/settings-store'
import { createStoryRepository } from '../repositories/story-repository'
import { createIllustrationStore } from '../storage/illustration-store'
import { createZipLibraryArchive, defaultLibraryFileName } from './zip-library-archive'

const PNG_BYTES = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0x01, 0x02])
const JPG_BYTES = Buffer.from([0xff, 0xd8, 0xff, 0xe0, 0x0a, 0x0b])
const FAKE_SECRET = 'sk-fake-secret-do-not-export'

function makeStory(overrides: Partial<StoryRecord> = {}): StoryRecord {
  return {
    id: 'story-a',
    createdAt: '2026-12-02T10:00:00.000Z',
    ageBand: '6-7',
    mode: 'surprise',
    inspiration: null,
    seed: { mainTag: '分享', character: '小松鼠', scene: '雪地', object: '围巾' },
    title: '雪地里的围巾',
    oneLiner: '小松鼠把围巾送给朋友',
    paragraphs: ['小松鼠在雪地里走。', '它遇见小兔。'],
    visualAnchor: '一只戴红围巾的小松鼠',
    mainTag: '分享',
    subTags: ['好奇心'],
    endingForm: '物件式',
    wordCount: 13,
    preferredTags: null,
    textModel: 'deepseek-v4-flash',
    imageModel: 'wan2.7-image',
    promptVersion: '1',
    selfCheck: {
      scores: { ageFit: 5, aftertaste: 4, childlikeLanguage: 5, structure: 4 },
      weakest: '回味',
      resemblance: '无',
      adaptationNote: '无',
    },
    ...overrides,
  }
}

function makeIllustration(overrides: Partial<StoryIllustration> = {}): StoryIllustration {
  return {
    storyId: 'story-a',
    sceneIndex: 0,
    afterParagraph: 1,
    description: '小松鼠在雪地里发现一条围巾',
    fileName: '0.png',
    ...overrides,
  }
}

/** 用 yauzl 读完整个包；条目名 → 解压后字节。 */
function readZipEntries(filePath: string): Promise<Map<string, Buffer>> {
  return new Promise((resolve, reject) => {
    yauzl.open(filePath, { lazyEntries: true }, (openError, zipFile) => {
      if (openError || !zipFile) {
        reject(openError ?? new Error('无法打开 ZIP'))
        return
      }
      const entries = new Map<string, Buffer>()
      zipFile.on('error', reject)
      zipFile.on('end', () => resolve(entries))
      zipFile.on('entry', (entry) => {
        if (entry.fileName.endsWith('/')) {
          zipFile.readEntry()
          return
        }
        zipFile.openReadStream(entry, (streamError, stream) => {
          if (streamError || !stream) {
            reject(streamError ?? new Error('无法读取条目'))
            return
          }
          const chunks: Buffer[] = []
          stream.on('data', (chunk: Buffer) => chunks.push(chunk))
          stream.on('error', reject)
          stream.on('end', () => {
            entries.set(entry.fileName, Buffer.concat(chunks))
            zipFile.readEntry()
          })
        })
      })
      zipFile.readEntry()
    })
  })
}

const tempRoots: string[] = []

function makeRoot(): string {
  const root = mkdtempSync(join(tmpdir(), 'storiette-archive-'))
  tempRoots.push(root)
  return root
}

afterEach(() => {
  for (const root of tempRoots.splice(0)) {
    rmSync(root, { recursive: true, force: true })
  }
})

let root: string
let db: Database.Database
let repository: ReturnType<typeof createStoryRepository>
let illustrationStore: ReturnType<typeof createIllustrationStore>
let settingsStore: ReturnType<typeof createSettingsStore>
let archive: ReturnType<typeof createZipLibraryArchive>

const FIXED_NOW = '2026-12-05T08:09:10.111Z'
const clock: Clock = { now: () => new Date(FIXED_NOW) }

beforeEach(() => {
  root = makeRoot()
  db = openDatabase(':memory:')
  runMigrations(db)
  repository = createStoryRepository(db)
  illustrationStore = createIllustrationStore({ rootDir: root })
  settingsStore = createSettingsStore(db)
  archive = createZipLibraryArchive({ rootDir: root, repository, illustrationStore, clock })
})

afterEach(() => {
  db.close()
})

/** 插库并落盘插图文件，模拟生成完成后的库。 */
async function seedStory(
  story: StoryRecord,
  illustrations: StoryIllustration[],
  bytes: Buffer = PNG_BYTES,
): Promise<void> {
  await repository.insertStory(story, illustrations)
  for (const illustration of illustrations) {
    const filePath = illustrationStore.resolveFinalPath(illustration.storyId, illustration.fileName)
    mkdirSync(dirname(filePath), { recursive: true })
    writeFileSync(filePath, bytes)
  }
}

async function seedTwoStories(): Promise<void> {
  await seedStory(makeStory(), [
    makeIllustration({ sceneIndex: 0, afterParagraph: 1, fileName: '0.png' }),
    makeIllustration({ sceneIndex: 1, afterParagraph: 2, fileName: '1.jpg' }),
  ])
  await seedStory(
    makeStory({
      id: 'story-b',
      createdAt: '2026-12-02T11:00:00.000Z',
      ageBand: '8-10',
      mode: 'inspiration',
      inspiration: '一只想飞的小猪',
      seed: null,
      title: '想飞的小猪',
      oneLiner: '小猪用气球飞上了屋顶',
      mainTag: '勇气',
      subTags: ['好奇心'],
      endingForm: '反转式',
    }),
    [makeIllustration({ storyId: 'story-b', sceneIndex: 0, fileName: 'cover.png' })],
  )
  // 第二张换一种字节，证明每个插图条目独立流式写入。
  writeFileSync(join(root, 'illustrations', 'story-a', '1.jpg'), JPG_BYTES)
}

describe('defaultLibraryFileName（spec §2.6 默认文件名）', () => {
  it('按本机时区的 YYYYMMDD 生成 storiette-library-YYYYMMDD.zip', () => {
    expect(defaultLibraryFileName(new Date(2026, 11, 2, 23, 30))).toBe(
      'storiette-library-20261202.zip',
    )
    expect(defaultLibraryFileName(new Date(2026, 0, 5, 0, 5))).toBe(
      'storiette-library-20260105.zip',
    )
  })
})

describe('exportToFile（spec §2.6 导出范围与清单）', () => {
  it('写出 manifest.json 与全部插图，清单字段对齐 spec 示例', async () => {
    await seedTwoStories()
    const target = join(root, 'out', 'library.zip')
    mkdirSync(dirname(target))

    const summary = await archive.exportToFile(target)

    expect(summary).toEqual({ storyCount: 2, illustrationCount: 3 })
    const entries = await readZipEntries(target)
    expect([...entries.keys()].sort()).toEqual([
      'images/story-a/0.png',
      'images/story-a/1.jpg',
      'images/story-b/0.png',
      'manifest.json',
    ])
    expect(entries.get('images/story-a/0.png')).toEqual(PNG_BYTES)
    expect(entries.get('images/story-a/1.jpg')).toEqual(JPG_BYTES)
    expect(entries.get('images/story-b/0.png')).toEqual(PNG_BYTES)

    const manifest = JSON.parse(entries.get('manifest.json')!.toString('utf8')) as {
      format_version: number
      app: string
      app_version: string
      exported_at: string
      stories: Array<Record<string, unknown>>
    }
    expect(manifest.format_version).toBe(1)
    expect(manifest.app).toBe('storiette-factory')
    expect(manifest.app_version).toBe('1.0.0')
    expect(manifest.exported_at).toBe(FIXED_NOW)
    expect(manifest.stories).toHaveLength(2)

    const storyA = manifest.stories.find((story) => story['id'] === 'story-a')
    expect(storyA).toEqual({
      id: 'story-a',
      created_at: '2026-12-02T10:00:00.000Z',
      age_band: '6-7',
      mode: 'surprise',
      inspiration: null,
      seed: { main_tag: '分享', character: '小松鼠', scene: '雪地', object: '围巾' },
      title: '雪地里的围巾',
      one_liner: '小松鼠把围巾送给朋友',
      paragraphs: ['小松鼠在雪地里走。', '它遇见小兔。'],
      visual_anchor: '一只戴红围巾的小松鼠',
      main_tag: '分享',
      sub_tags: ['好奇心'],
      ending_form: '物件式',
      word_count: 13,
      text_model: 'deepseek-v4-flash',
      image_model: 'wan2.7-image',
      prompt_version: '1',
      self_check: makeStory().selfCheck,
      illustrations: [
        {
          scene_index: 0,
          after_paragraph: 1,
          description: '小松鼠在雪地里发现一条围巾',
          file: 'images/story-a/0.png',
        },
        {
          scene_index: 1,
          after_paragraph: 2,
          description: '小松鼠在雪地里发现一条围巾',
          file: 'images/story-a/1.jpg',
        },
      ],
    })

    // 插图条目按 scene_index 命名，原 fileName（cover.png）不进入包布局。
    const storyB = manifest.stories.find((story) => story['id'] === 'story-b')
    expect(storyB?.['age_band']).toBe('8-10')
    expect(storyB?.['illustrations']).toEqual([
      {
        scene_index: 0,
        after_paragraph: 1,
        description: '小松鼠在雪地里发现一条围巾',
        file: 'images/story-b/0.png',
      },
    ])
  })

  it('不包含设置与密钥（假密钥在包内零命中）', async () => {
    await seedTwoStories()
    await settingsStore.set('text.apiKey', `enc:v1:${FAKE_SECRET}`)
    await settingsStore.set('image.dashscopeApiKey', `enc:v1:${FAKE_SECRET}-image`)
    await settingsStore.set('text.baseUrl', 'https://api.example.com/v1')
    const target = join(root, 'out', 'library.zip')
    mkdirSync(dirname(target))

    await archive.exportToFile(target)

    const entries = await readZipEntries(target)
    expect([...entries.keys()].some((name) => name.includes('settings'))).toBe(false)
    const decompressed = Buffer.concat([...entries.values()]).toString('utf8')
    expect(decompressed).not.toContain(FAKE_SECRET)
    expect(decompressed).not.toContain('settings')
    expect(decompressed).not.toContain('api.example.com')

    // 未压缩的原始字节同样不应出现假密钥。
    expect(readFileSync(target).includes(Buffer.from(FAKE_SECRET))).toBe(false)
    expect(await settingsStore.all()).toEqual({
      'image.dashscopeApiKey': `enc:v1:${FAKE_SECRET}-image`,
      'text.apiKey': `enc:v1:${FAKE_SECRET}`,
      'text.baseUrl': 'https://api.example.com/v1',
    })
  })

  it('先写临时文件再原子改名：目标被覆盖，目录里不留临时文件', async () => {
    await seedTwoStories()
    const outDir = join(root, 'out')
    mkdirSync(outDir)
    const target = join(outDir, 'library.zip')
    writeFileSync(target, 'not a zip yet')

    await archive.exportToFile(target)

    expect(readdirSync(outDir)).toEqual(['library.zip'])
    const entries = await readZipEntries(target)
    expect(entries.has('manifest.json')).toBe(true)
  })

  it('写目标失败 → E_EXPORT_IO，且不留下部分文件', async () => {
    await seedTwoStories()
    const target = join(root, 'missing-dir', 'library.zip')

    await expect(archive.exportToFile(target)).rejects.toMatchObject({
      code: ERROR_CODES.exportIo,
    })
  })

  it('插图文件缺失 → E_EXPORT_IO，临时文件被清理', async () => {
    await repository.insertStory(makeStory(), [makeIllustration({ fileName: '0.png' })])
    const outDir = join(root, 'out')
    mkdirSync(outDir)

    await expect(archive.exportToFile(join(outDir, 'library.zip'))).rejects.toMatchObject({
      code: ERROR_CODES.exportIo,
    })
    expect(readdirSync(outDir)).toEqual([])
  })

  it('仓储读取失败 → 保留 E_DB，不吞成 E_EXPORT_IO', async () => {
    const failingArchive = createZipLibraryArchive({
      rootDir: root,
      repository: {
        ...repository,
        async listAllForExport() {
          throw serviceError(ERROR_CODES.db, '数据库读取失败')
        },
      },
      illustrationStore,
      clock,
    })
    const outDir = join(root, 'out')
    mkdirSync(outDir)

    await expect(failingArchive.exportToFile(join(outDir, 'library.zip'))).rejects.toMatchObject({
      code: ERROR_CODES.db,
    })
    expect(readdirSync(outDir)).toEqual([])
  })
})

// ---------------------------------------------------------------------------
// 导入：真实临时目录 + 程序化 ZIP 夹具
// ---------------------------------------------------------------------------

/** spec §2.6 形状的清单故事（snake_case）；导入侧只校验类型与形状。 */
function manifestStory(overrides: Record<string, unknown> = {}): Record<string, unknown> {
  return {
    id: 'story-a',
    created_at: '2026-12-02T10:00:00.000Z',
    age_band: '6-7',
    mode: 'surprise',
    inspiration: null,
    seed: { main_tag: '分享', character: '小松鼠', scene: '雪地', object: '围巾' },
    title: '雪地里的围巾',
    one_liner: '小松鼠把围巾送给朋友',
    paragraphs: ['小松鼠在雪地里走。', '它遇见小兔。'],
    visual_anchor: '一只戴红围巾的小松鼠',
    main_tag: '未来的主题',
    sub_tags: ['好奇心'],
    ending_form: '未来式',
    word_count: 999,
    text_model: 'deepseek-v4-flash',
    image_model: 'wan2.7-image',
    prompt_version: '1',
    self_check: { scores: { ageFit: 5 }, weakest: '回味' },
    illustrations: [
      {
        scene_index: 0,
        after_paragraph: 1,
        description: '雪地里的松鼠',
        file: 'images/story-a/0.png',
      },
    ],
    ...overrides,
  }
}

function manifestOf(stories: unknown[], overrides: Record<string, unknown> = {}): Buffer {
  return Buffer.from(
    JSON.stringify({
      format_version: 1,
      app: 'storiette-factory',
      app_version: '0.1.0',
      exported_at: '2026-12-02T12:00:00.000Z',
      stories,
      ...overrides,
    }),
    'utf8',
  )
}

interface ZipEntryInput {
  name: string
  data: Buffer | string
}

/** 内存里拼一个 ZIP（store 方法、不压缩，便于做字节级改名）。 */
async function buildZipBuffer(entries: ZipEntryInput[]): Promise<Buffer> {
  const zip = new ZipFile()
  for (const entry of entries) {
    zip.addBuffer(Buffer.from(entry.data), entry.name, { compress: false })
  }
  zip.end()
  const chunks: Buffer[] = []
  for await (const chunk of zip.outputStream) {
    chunks.push(chunk as Buffer)
  }
  return Buffer.concat(chunks)
}

async function writeZipFile(targetPath: string, entries: ZipEntryInput[]): Promise<void> {
  writeFileSync(targetPath, await buildZipBuffer(entries))
}

/** 手工拼一个 store 方法、空文件名的 ZIP（yazl 拒绝写入空名，只能自己拼）。 */
function emptyNameZipBuffer(): Buffer {
  const uint16 = (value: number): Buffer => {
    const buffer = Buffer.alloc(2)
    buffer.writeUInt16LE(value)
    return buffer
  }
  const uint32 = (value: number): Buffer => {
    const buffer = Buffer.alloc(4)
    buffer.writeUInt32LE(value)
    return buffer
  }
  const data = Buffer.from('x')
  const localHeader = Buffer.concat([
    uint32(0x04034b50),
    uint16(20),
    uint16(0x0800),
    uint16(0),
    uint16(0),
    uint16(0),
    uint32(0),
    uint32(data.length),
    uint32(data.length),
    uint16(0),
    uint16(0),
    data,
  ])
  const centralDirectory = Buffer.concat([
    uint32(0x02014b50),
    uint16(20),
    uint16(20),
    uint16(0x0800),
    uint16(0),
    uint16(0),
    uint16(0),
    uint32(0),
    uint32(data.length),
    uint32(data.length),
    uint16(0),
    uint16(0),
    uint16(0),
    uint16(0),
    uint32(0),
    uint32(0),
  ])
  const endRecord = Buffer.concat([
    uint32(0x06054b50),
    uint16(0),
    uint16(0),
    uint16(1),
    uint16(1),
    uint32(centralDirectory.length),
    uint32(localHeader.length),
    uint16(0),
  ])
  return Buffer.concat([localHeader, centralDirectory, endRecord])
}

/** 等长替换条目名（本地头与中央目录各一次）。 */
function patchEntryNames(buffer: Buffer, pairs: Array<[string, string]>): Buffer {
  let text = buffer.toString('latin1')
  for (const [from, to] of pairs) {
    if (from.length !== to.length) {
      throw new Error(`占位名长度不一致：${from} / ${to}`)
    }
    text = text.split(from).join(to)
  }
  return Buffer.from(text, 'latin1')
}

describe('preferred_tags 导出与导入（spec §4）', () => {
  it('导出仅在有方向时写 preferred_tags，无方向不出现该键', async () => {
    await seedStory(makeStory({ preferredTags: ['勇气', '好奇心'] }), [makeIllustration()])
    await seedStory(
      makeStory({ id: 'story-b', createdAt: '2026-12-02T11:00:00.000Z', preferredTags: null }),
      [makeIllustration({ storyId: 'story-b', fileName: '0.png' })],
    )
    const target = join(root, 'out', 'library.zip')
    mkdirSync(dirname(target))

    await archive.exportToFile(target)

    const entries = await readZipEntries(target)
    const manifest = JSON.parse(entries.get('manifest.json')!.toString('utf8')) as {
      format_version: number
      stories: Array<Record<string, unknown>>
    }
    expect(manifest.format_version).toBe(1)
    expect(manifest.stories.find((story) => story['id'] === 'story-a')?.['preferred_tags']).toEqual(
      ['勇气', '好奇心'],
    )
    expect(manifest.stories.find((story) => story['id'] === 'story-b')).not.toHaveProperty(
      'preferred_tags',
    )
  })

  it('导入：存在则落库，缺失或 null 导入为 null（旧包兼容）', async () => {
    const zipPath = join(root, 'incoming.zip')
    const illustration = (id: string) => [
      {
        scene_index: 0,
        after_paragraph: 1,
        description: '雪地里的松鼠',
        file: `images/${id}/0.png`,
      },
    ]
    await writeZipFile(zipPath, [
      {
        name: 'manifest.json',
        data: manifestOf([
          manifestStory({ id: 'story-a', preferred_tags: ['勇气', '好奇心'] }),
          manifestStory({
            id: 'story-b',
            preferred_tags: null,
            illustrations: illustration('story-b'),
          }),
          manifestStory({ id: 'story-c', illustrations: illustration('story-c') }),
        ]),
      },
      { name: 'images/story-a/0.png', data: PNG_BYTES },
      { name: 'images/story-b/0.png', data: PNG_BYTES },
      { name: 'images/story-c/0.png', data: PNG_BYTES },
    ])

    const summary = await archive.importFromFile(zipPath)

    expect(summary).toEqual({ imported: 3, skipped: 0, failed: 0, warnings: [] })
    const stories = new Map(
      (await repository.listAllForExport()).map((record) => [record.story.id, record.story]),
    )
    expect(stories.get('story-a')?.preferredTags).toEqual(['勇气', '好奇心'])
    expect(stories.get('story-b')?.preferredTags).toBeNull()
    expect(stories.get('story-c')?.preferredTags).toBeNull()
  })

  it('preferred_tags 形状非法 → 该篇 failed，其他篇继续导入', async () => {
    const zipPath = join(root, 'incoming.zip')
    await writeZipFile(zipPath, [
      {
        name: 'manifest.json',
        data: manifestOf([
          manifestStory({ id: 'story-a' }),
          manifestStory({ id: 'story-bad', preferred_tags: '勇气' }),
        ]),
      },
      { name: 'images/story-a/0.png', data: PNG_BYTES },
    ])

    const summary = await archive.importFromFile(zipPath)

    expect(summary.imported).toBe(1)
    expect(summary.failed).toBe(1)
    expect(summary.warnings[0]).toContain('story-bad')
    expect(summary.warnings[0]).toContain('preferred_tags')
    expect(await repository.exists('story-bad')).toBe(false)
  })
})

describe('v1.0 升级回归：删除与备份恢复（ADR-0003）', () => {
  it('删除旧 8–10 故事后导出不含该篇；导入删除前的旧包恢复它；不产生墓碑', async () => {
    await seedTwoStories()
    const outDir = join(root, 'out')
    mkdirSync(outDir)
    const backupPath = join(outDir, 'before-delete.zip')
    await archive.exportToFile(backupPath)

    // 与服务层同一顺序：先删故事行（级联插图行），再清插图目录。
    await repository.deleteStory('story-b')
    await illustrationStore.deleteFinal('story-b')
    expect(existsSync(join(root, 'illustrations', 'story-b'))).toBe(false)

    // 删除后导出：manifest 不含该篇，ZIP 里也没有它的插图。
    const afterPath = join(outDir, 'after-delete.zip')
    await archive.exportToFile(afterPath)
    const afterEntries = await readZipEntries(afterPath)
    expect([...afterEntries.keys()].sort()).toEqual([
      'images/story-a/0.png',
      'images/story-a/1.jpg',
      'manifest.json',
    ])
    const afterManifest = JSON.parse(afterEntries.get('manifest.json')!.toString('utf8')) as {
      format_version: number
      stories: Array<Record<string, unknown>>
    }
    expect(afterManifest.format_version).toBe(1)
    expect(afterManifest.stories.map((story) => story['id'])).toEqual(['story-a'])

    // 备份恢复：旧包导入把已删故事原样带回，现存同 id 故事跳过不覆盖。
    const summary = await archive.importFromFile(backupPath)
    expect(summary).toEqual({ imported: 1, skipped: 1, failed: 0, warnings: [] })

    const records = await repository.listAllForExport()
    expect(records.map((record) => record.story.id).sort()).toEqual(['story-a', 'story-b'])
    const restored = records.find((record) => record.story.id === 'story-b')?.story
    expect(restored).toMatchObject({
      ageBand: '8-10',
      promptVersion: '1',
      preferredTags: null,
      title: '想飞的小猪',
    })
    expect(readFileSync(join(root, 'illustrations', 'story-b', '0.png'))).toEqual(PNG_BYTES)
    expect((await repository.load('story-a')).title).toBe('雪地里的围巾')
    expect((await repository.load('story-b')).images).toEqual([
      { sceneIndex: 0, afterParagraph: 1, url: 'storiette-image://story-b/0.png' },
    ])

    // 无墓碑：库里仍然只有三张原始表，计数只看现存故事行。
    const tables = db
      .prepare(
        "SELECT name FROM sqlite_master WHERE type = 'table' AND name NOT LIKE 'sqlite_%' ORDER BY name",
      )
      .all() as Array<{ name: string }>
    expect(tables).toEqual([
      { name: 'settings' },
      { name: 'stories' },
      { name: 'story_illustrations' },
    ])
  })

  it('v1.1 新包导出后导入空库：四种年龄带、方向与 prompt_version 原样保留（不做重校验）', async () => {
    const fixtures = [
      { id: 'story-6-7', ageBand: '6-7', promptVersion: '2', preferredTags: null },
      { id: 'story-8-9', ageBand: '8-9', promptVersion: '2', preferredTags: ['勇气'] },
      {
        id: 'story-10-12',
        ageBand: '10-12',
        promptVersion: '2',
        preferredTags: ['公平', '好奇心'],
      },
      { id: 'story-8-10', ageBand: '8-10', promptVersion: '1', preferredTags: null },
    ] as const
    for (const [index, fixture] of fixtures.entries()) {
      await seedStory(
        makeStory({
          id: fixture.id,
          createdAt: `2026-12-0${index + 1}T10:00:00.000Z`,
          ageBand: fixture.ageBand,
          promptVersion: fixture.promptVersion,
          preferredTags: fixture.preferredTags === null ? null : [...fixture.preferredTags],
          title: `故事 ${fixture.id}`,
        }),
        [makeIllustration({ storyId: fixture.id, fileName: '0.png' })],
      )
    }
    const outDir = join(root, 'out')
    mkdirSync(outDir)
    const exportPath = join(outDir, 'library.zip')
    await archive.exportToFile(exportPath)

    // 空库：新 root + 新内存库，走真实导入并保留导出值。
    const importRoot = makeRoot()
    const importDb = openDatabase(':memory:')
    try {
      runMigrations(importDb)
      const importRepository = createStoryRepository(importDb)
      const importStore = createIllustrationStore({ rootDir: importRoot })
      const importArchive = createZipLibraryArchive({
        rootDir: importRoot,
        repository: importRepository,
        illustrationStore: importStore,
        clock,
      })

      const summary = await importArchive.importFromFile(exportPath)
      // 13 字正文的 10–12 故事也能导入：备份恢复不按新硬边界重校验。
      expect(summary).toEqual({ imported: 4, skipped: 0, failed: 0, warnings: [] })

      const byId = new Map(
        (await importRepository.listAllForExport()).map((record) => [record.story.id, record]),
      )
      for (const fixture of fixtures) {
        const record = byId.get(fixture.id)
        expect(record?.story).toMatchObject({
          id: fixture.id,
          ageBand: fixture.ageBand,
          promptVersion: fixture.promptVersion,
          preferredTags: fixture.preferredTags === null ? null : [...fixture.preferredTags],
          wordCount: 13,
        })
        expect(record?.illustrations).toEqual([
          {
            storyId: fixture.id,
            sceneIndex: 0,
            afterParagraph: 1,
            description: '小松鼠在雪地里发现一条围巾',
            fileName: '0.png',
          },
        ])
        expect(readFileSync(join(importRoot, 'illustrations', fixture.id, '0.png'))).toEqual(
          PNG_BYTES,
        )
      }
    } finally {
      importDb.close()
    }
  })
})

describe('importFromFile（spec §2.6 导入语义）', () => {
  it('导入新故事、重算字数、保留非枚举标签；导入后 list 可见且清单文件优先于旧值', async () => {
    const zipPath = join(root, 'incoming.zip')
    await writeZipFile(zipPath, [
      {
        name: 'manifest.json',
        data: manifestOf([
          manifestStory({ future_field: { nested: true } }),
          manifestStory({
            id: 'story-b',
            title: '想飞的小猪',
            paragraphs: ['小猪想飞。'],
            illustrations: [
              {
                scene_index: 0,
                after_paragraph: 1,
                description: '屋顶上的小猪',
                file: 'images/story-b/0.png',
              },
            ],
          }),
        ]),
      },
      { name: 'images/story-a/0.png', data: PNG_BYTES },
      { name: 'images/story-b/0.png', data: JPG_BYTES },
    ])

    const summary = await archive.importFromFile(zipPath)

    expect(summary).toEqual({ imported: 2, skipped: 0, failed: 0, warnings: [] })
    const detail = await repository.load('story-a')
    expect(detail.wordCount).toBe(13)
    expect(detail.mainTag).toBe('未来的主题')
    const stored = (await repository.listAllForExport()).find(
      (record) => record.story.id === 'story-a',
    )
    expect(stored?.story.endingForm).toBe('未来式')
    expect(stored?.illustrations).toEqual([
      {
        storyId: 'story-a',
        sceneIndex: 0,
        afterParagraph: 1,
        description: '雪地里的松鼠',
        fileName: '0.png',
      },
    ])
    expect(detail.images).toEqual([
      { sceneIndex: 0, afterParagraph: 1, url: 'storiette-image://story-a/0.png' },
    ])
    expect((await repository.list({})).map((story) => story.id).sort()).toEqual([
      'story-a',
      'story-b',
    ])
    expect(readFileSync(join(root, 'illustrations', 'story-a', '0.png'))).toEqual(PNG_BYTES)
    expect(readFileSync(join(root, 'illustrations', 'story-b', '0.png'))).toEqual(JPG_BYTES)
    // 导入临时目录用后即删。
    expect(readdirSync(join(root, 'tmp'))).toEqual([])
  })

  it('导入四种年龄带（含旧 8-10）并原样落库', async () => {
    const ageBands = ['6-7', '8-9', '10-12', '8-10'] as const
    const zipPath = join(root, 'incoming.zip')
    const stories = ageBands.map((ageBand) => {
      const id = `story-${ageBand}`
      return manifestStory({
        id,
        age_band: ageBand,
        illustrations: [
          {
            scene_index: 0,
            after_paragraph: 1,
            description: '雪地里的松鼠',
            file: `images/${id}/0.png`,
          },
        ],
      })
    })
    await writeZipFile(zipPath, [
      { name: 'manifest.json', data: manifestOf(stories) },
      ...ageBands.map((ageBand) => ({
        name: `images/story-${ageBand}/0.png`,
        data: PNG_BYTES,
      })),
    ])

    const summary = await archive.importFromFile(zipPath)

    expect(summary).toEqual({ imported: 4, skipped: 0, failed: 0, warnings: [] })
    const stored = await repository.listAllForExport()
    const byAgeBand = new Map(stored.map((record) => [record.story.ageBand, record.story.id]))
    for (const ageBand of ageBands) {
      expect(byAgeBand.get(ageBand)).toBe(`story-${ageBand}`)
    }
  })

  it('重复导入同一包：全部 skipped，文件不变化', async () => {
    const zipPath = join(root, 'incoming.zip')
    await writeZipFile(zipPath, [
      { name: 'manifest.json', data: manifestOf([manifestStory()]) },
      { name: 'images/story-a/0.png', data: PNG_BYTES },
    ])
    await archive.importFromFile(zipPath)
    const bytesBefore = readFileSync(join(root, 'illustrations', 'story-a', '0.png'))

    const summary = await archive.importFromFile(zipPath)

    expect(summary).toEqual({ imported: 0, skipped: 1, failed: 0, warnings: [] })
    expect(readdirSync(join(root, 'illustrations', 'story-a'))).toEqual(['0.png'])
    expect(readFileSync(join(root, 'illustrations', 'story-a', '0.png'))).toEqual(bytesBefore)
    expect(readdirSync(join(root, 'tmp'))).toEqual([])
  })

  it('库中已存在同 id：跳过且不覆盖本地故事', async () => {
    await seedStory(
      makeStory({ title: '本地版本' }),
      [makeIllustration({ fileName: '0.png' })],
      JPG_BYTES,
    )
    const zipPath = join(root, 'incoming.zip')
    await writeZipFile(zipPath, [
      {
        name: 'manifest.json',
        data: manifestOf([
          manifestStory({ title: '包里的版本' }),
          manifestStory({
            id: 'story-b',
            illustrations: [
              {
                scene_index: 0,
                after_paragraph: 1,
                description: '屋顶上的小猪',
                file: 'images/story-b/0.png',
              },
            ],
          }),
        ]),
      },
      { name: 'images/story-a/0.png', data: PNG_BYTES },
      { name: 'images/story-b/0.png', data: PNG_BYTES },
    ])

    const summary = await archive.importFromFile(zipPath)

    expect(summary).toEqual({ imported: 1, skipped: 1, failed: 0, warnings: [] })
    expect((await repository.load('story-a')).title).toBe('本地版本')
    // 已有故事的插图文件未被覆盖。
    expect(readFileSync(join(root, 'illustrations', 'story-a', '0.png'))).toEqual(JPG_BYTES)
    expect(await repository.exists('story-b')).toBe(true)
  })

  it('坏一篇：该篇 failed，其他篇继续导入，warnings 带 storyId 与原因', async () => {
    const broken = manifestStory({ id: 'story-b' })
    delete broken['title']
    const zipPath = join(root, 'incoming.zip')
    await writeZipFile(zipPath, [
      { name: 'manifest.json', data: manifestOf([manifestStory(), broken]) },
      { name: 'images/story-a/0.png', data: PNG_BYTES },
    ])

    const summary = await archive.importFromFile(zipPath)

    expect(summary.imported).toBe(1)
    expect(summary.failed).toBe(1)
    expect(summary.skipped).toBe(0)
    expect(summary.warnings).toHaveLength(1)
    expect(summary.warnings[0]).toContain('story-b')
    expect(summary.warnings[0]).toContain('title')
    expect(await repository.exists('story-a')).toBe(true)
    expect(await repository.exists('story-b')).toBe(false)
    expect(existsSync(join(root, 'illustrations', 'story-b'))).toBe(false)
  })

  it('插图条目在包里缺失：该篇 failed，不留下半成品目录', async () => {
    const zipPath = join(root, 'incoming.zip')
    await writeZipFile(zipPath, [{ name: 'manifest.json', data: manifestOf([manifestStory()]) }])

    const summary = await archive.importFromFile(zipPath)

    expect(summary.imported).toBe(0)
    expect(summary.failed).toBe(1)
    expect(summary.warnings[0]).toContain('story-a')
    expect(summary.warnings[0]).toContain('0.png')
    expect(existsSync(join(root, 'illustrations', 'story-a'))).toBe(false)
    expect(await repository.exists('story-a')).toBe(false)
  })

  it('事务插入失败：回滚该篇并删除已复制的插图', async () => {
    const failingRepository: StoryRepository = {
      ...repository,
      insertStory: async () => {
        throw Object.assign(
          new Error('故事库写入失败'),
          serviceError(ERROR_CODES.db, '故事库写入失败'),
        )
      },
    }
    const failingArchive = createZipLibraryArchive({
      rootDir: root,
      repository: failingRepository,
      illustrationStore,
      clock,
    })
    const zipPath = join(root, 'incoming.zip')
    await writeZipFile(zipPath, [
      { name: 'manifest.json', data: manifestOf([manifestStory()]) },
      { name: 'images/story-a/0.png', data: PNG_BYTES },
    ])

    const summary = await failingArchive.importFromFile(zipPath)

    expect(summary).toEqual({
      imported: 0,
      skipped: 0,
      failed: 1,
      warnings: [expect.stringContaining('story-a')],
    })
    expect(existsSync(join(root, 'illustrations', 'story-a'))).toBe(false)
    expect(await repository.exists('story-a')).toBe(false)
  })

  it.each([
    ['缺少 manifest.json', [{ name: 'images/story-a/0.png', data: PNG_BYTES }]],
    ['manifest.json 不是合法 JSON', [{ name: 'manifest.json', data: '{not json' }]],
    ['format_version 缺失', [{ name: 'manifest.json', data: JSON.stringify({ stories: [] }) }]],
    [
      'stories 不是数组',
      [{ name: 'manifest.json', data: JSON.stringify({ format_version: 1, stories: {} }) }],
    ],
  ])('清单级损坏（%s）→ E_IMPORT_FORMAT，整包不导入', async (_label, entries) => {
    const zipPath = join(root, 'incoming.zip')
    await writeZipFile(zipPath, entries as ZipEntryInput[])

    await expect(archive.importFromFile(zipPath)).rejects.toMatchObject({
      code: ERROR_CODES.importFormat,
    })
    expect(await repository.list({})).toEqual([])
    expect(readdirSync(join(root, 'tmp'))).toEqual([])
  })

  it('format_version 更高 → E_IMPORT_VERSION，整包不导入', async () => {
    const zipPath = join(root, 'incoming.zip')
    await writeZipFile(zipPath, [
      { name: 'manifest.json', data: manifestOf([manifestStory()], { format_version: 2 }) },
      { name: 'images/story-a/0.png', data: PNG_BYTES },
    ])

    await expect(archive.importFromFile(zipPath)).rejects.toMatchObject({
      code: ERROR_CODES.importVersion,
    })
    expect(await repository.list({})).toEqual([])
    expect(readdirSync(join(root, 'tmp'))).toEqual([])
  })

  it('包文件不存在 → E_IMPORT_IO；不是 ZIP 的字节 → E_IMPORT_FORMAT', async () => {
    await expect(archive.importFromFile(join(root, 'missing.zip'))).rejects.toMatchObject({
      code: ERROR_CODES.importIo,
    })

    const garbagePath = join(root, 'garbage.zip')
    writeFileSync(garbagePath, 'definitely not a zip')
    await expect(archive.importFromFile(garbagePath)).rejects.toMatchObject({
      code: ERROR_CODES.importFormat,
    })
    expect(readdirSync(join(root, 'tmp'))).toEqual([])
  })

  it('导入不读写设置表', async () => {
    await settingsStore.set('text.apiKey', `enc:v1:${FAKE_SECRET}`)
    await settingsStore.set('reader.fontSize', 'l')
    const before = await settingsStore.all()
    const zipPath = join(root, 'incoming.zip')
    await writeZipFile(zipPath, [
      { name: 'manifest.json', data: manifestOf([manifestStory()]) },
      // 外来包里的 settings.json 属于未知条目：不解包、不入库。
      { name: 'settings.json', data: JSON.stringify({ 'text.apiKey': 'sk-injected' }) },
      { name: 'images/story-a/0.png', data: PNG_BYTES },
    ])

    await archive.importFromFile(zipPath)

    expect(await settingsStore.all()).toEqual(before)
    expect(await repository.exists('story-a')).toBe(true)
  })

  it.each([
    ['.. 越界', [['xx/evil.txt', '../evil.txt']]],
    ['绝对路径', [['zabs', '/abs']]],
    ['反斜杠越界', [['images_.._evil.txt', 'images\\..\\evil.txt']]],
  ])('zip-slip（%s）→ E_IMPORT_FORMAT，且不写出临时根', async (_label, pairs) => {
    const buffer = await buildZipBuffer([
      { name: 'manifest.json', data: manifestOf([]) },
      { name: (pairs as Array<[string, string]>)[0][0], data: 'payload' },
    ])
    const zipPath = join(root, 'evil.zip')
    writeFileSync(zipPath, patchEntryNames(buffer, pairs as Array<[string, string]>))

    await expect(archive.importFromFile(zipPath)).rejects.toMatchObject({
      code: ERROR_CODES.importFormat,
    })
    expect(existsSync(join(root, 'tmp', 'evil.txt'))).toBe(false)
    expect(existsSync(join(root, 'evil.txt'))).toBe(false)
    expect(existsSync(join(dirname(root), 'evil.txt'))).toBe(false)
    expect(readdirSync(join(root, 'tmp'))).toEqual([])
  })

  it('空条目名 → E_IMPORT_FORMAT，且不写出临时根', async () => {
    const zipPath = join(root, 'empty-name.zip')
    writeFileSync(zipPath, emptyNameZipBuffer())

    await expect(archive.importFromFile(zipPath)).rejects.toMatchObject({
      code: ERROR_CODES.importFormat,
    })
    expect(existsSync(join(root, 'tmp'))).toBe(true)
    expect(readdirSync(join(root, 'tmp'))).toEqual([])
  })
})
