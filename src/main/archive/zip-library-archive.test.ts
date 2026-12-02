import { mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { dirname, join } from 'node:path'
import type Database from 'better-sqlite3'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import yauzl from 'yauzl'
import { ERROR_CODES } from '@core/contracts/errors'
import type { Clock } from '@core/contracts/ports'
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
    expect(manifest.app_version).toBe('0.1.0')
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
})
