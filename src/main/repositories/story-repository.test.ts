import type Database from 'better-sqlite3'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import type { StoryIllustration, StoryRecord } from '@core/contracts/types'
import { runMigrations } from '../db/migrations'
import { openDatabase } from '../db/open-database'
import { createStoryRepository } from './story-repository'
import type { StoryRepository } from '@core/contracts/ports'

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
    paragraphs: ['第一段', '第二段', '第三段'],
    visualAnchor: '一只戴红围巾的小松鼠，绘本水彩',
    mainTag: '分享',
    subTags: ['友谊', '诚实'],
    endingForm: '物件式',
    wordCount: 420,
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

let db: Database.Database
let repository: StoryRepository

beforeEach(() => {
  db = openDatabase(':memory:')
  runMigrations(db)
  repository = createStoryRepository(db)
})

afterEach(() => {
  db.close()
})

async function seedTwoStories(): Promise<void> {
  await repository.insertStory(makeStory(), [
    makeIllustration({ sceneIndex: 1, afterParagraph: 3, fileName: '1.png' }),
    makeIllustration({ sceneIndex: 0, afterParagraph: 1, fileName: '0.png' }),
  ])
  await repository.insertStory(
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
      wordCount: 600,
    }),
    [makeIllustration({ storyId: 'story-b', sceneIndex: 0, fileName: 'cover.png' })],
  )
}

describe('insertStory 与 load', () => {
  it('单事务写入故事与插图，load 返回 StoryDetail 且插图按 scene_index 排序', async () => {
    const story = makeStory()
    const illustrations = [
      makeIllustration({ sceneIndex: 1, afterParagraph: 3, fileName: '1.png' }),
      makeIllustration({ sceneIndex: 0, afterParagraph: 1, fileName: '0.png' }),
    ]

    await repository.insertStory(story, illustrations)
    const detail = await repository.load(story.id)

    expect(detail).toEqual({
      id: 'story-a',
      title: '雪地里的围巾',
      mainTag: '分享',
      subTags: ['友谊', '诚实'],
      wordCount: 420,
      createdAt: '2026-12-02T10:00:00.000Z',
      ageBand: '6-7',
      mode: 'surprise',
      inspiration: null,
      paragraphs: ['第一段', '第二段', '第三段'],
      images: [
        { sceneIndex: 0, afterParagraph: 1, url: 'storiette-image://story-a/0.png' },
        { sceneIndex: 1, afterParagraph: 3, url: 'storiette-image://story-a/1.png' },
      ],
    })
  })
})

describe('exists 与 list', () => {
  it('exists 只对真实存在的故事返回 true', async () => {
    await seedTwoStories()

    expect(await repository.exists('story-a')).toBe(true)
    expect(await repository.exists('story-b')).toBe(true)
    expect(await repository.exists('story-missing')).toBe(false)
  })

  it('list 按 created_at DESC 返回 StorySummary 投影，封面取 scene_index 最小插图', async () => {
    await seedTwoStories()

    expect(await repository.list({})).toEqual([
      {
        id: 'story-b',
        title: '想飞的小猪',
        mainTag: '勇气',
        subTags: ['好奇心'],
        wordCount: 600,
        createdAt: '2026-12-02T11:00:00.000Z',
        coverUrl: 'storiette-image://story-b/cover.png',
      },
      {
        id: 'story-a',
        title: '雪地里的围巾',
        mainTag: '分享',
        subTags: ['友谊', '诚实'],
        wordCount: 420,
        createdAt: '2026-12-02T10:00:00.000Z',
        coverUrl: 'storiette-image://story-a/0.png',
      },
    ])
  })

  it('相同 created_at 时顺序稳定，不改变 DESC 语义', async () => {
    const timestamp = '2026-12-02T10:00:00.000Z'
    await repository.insertStory(makeStory({ id: 'story-b', title: 'B', createdAt: timestamp }), [
      makeIllustration({ storyId: 'story-b', fileName: '0.png' }),
    ])
    await repository.insertStory(makeStory({ id: 'story-a', title: 'A', createdAt: timestamp }), [
      makeIllustration({ storyId: 'story-a', fileName: '0.png' }),
    ])

    const summaries = await repository.list({})
    expect(summaries.map((summary) => summary.id)).toEqual(['story-a', 'story-b'])
  })

  it('空库返回空数组', async () => {
    expect(await repository.list({})).toEqual([])
  })
})

describe('list 标签筛选（JSON1）', () => {
  it('主标签命中', async () => {
    await seedTwoStories()

    const summaries = await repository.list({ tag: '勇气' })
    expect(summaries.map((summary) => summary.id)).toEqual(['story-b'])
  })

  it('任一辅标签命中即返回', async () => {
    await seedTwoStories()

    expect((await repository.list({ tag: '友谊' })).map((summary) => summary.id)).toEqual([
      'story-a',
    ])
    expect((await repository.list({ tag: '诚实' })).map((summary) => summary.id)).toEqual([
      'story-a',
    ])
    expect((await repository.list({ tag: '好奇心' })).map((summary) => summary.id)).toEqual([
      'story-b',
    ])
  })

  it('不是数组元素的前缀/子串不命中', async () => {
    await seedTwoStories()

    expect(await repository.list({ tag: '友' })).toEqual([])
  })

  it('无匹配返回空数组', async () => {
    await seedTwoStories()

    expect(await repository.list({ tag: '不存在' })).toEqual([])
  })
})

describe('recent 与 listAllForExport', () => {
  it('recent 按 created_at DESC 最多 limit 条，只含换一篇避免清单字段', async () => {
    await seedTwoStories()

    expect(await repository.recent(5)).toEqual([
      {
        title: '想飞的小猪',
        oneLiner: '小猪用气球飞上了屋顶',
        mainTag: '勇气',
        endingForm: '反转式',
      },
      {
        title: '雪地里的围巾',
        oneLiner: '小松鼠把围巾送给朋友',
        mainTag: '分享',
        endingForm: '物件式',
      },
    ])
    expect((await repository.recent(1)).map((digest) => digest.title)).toEqual(['想飞的小猪'])
  })

  it('listAllForExport 返回完整故事与全部插图行，JSON 字段往返不丢', async () => {
    await seedTwoStories()

    const records = await repository.listAllForExport()
    expect(records).toHaveLength(2)

    const byId = new Map(records.map((record) => [record.story.id, record]))
    expect(byId.get('story-a')).toEqual({
      story: makeStory(),
      illustrations: [
        {
          storyId: 'story-a',
          sceneIndex: 0,
          afterParagraph: 1,
          description: '小松鼠在雪地里发现一条围巾',
          fileName: '0.png',
        },
        {
          storyId: 'story-a',
          sceneIndex: 1,
          afterParagraph: 3,
          description: '小松鼠在雪地里发现一条围巾',
          fileName: '1.png',
        },
      ],
    })
    expect(byId.get('story-b')?.story).toMatchObject({
      id: 'story-b',
      mode: 'inspiration',
      inspiration: '一只想飞的小猪',
      seed: null,
      subTags: ['好奇心'],
      selfCheck: makeStory().selfCheck,
    })
  })
})

describe('preferred_tags_json（spec §4）', () => {
  it('带方向的记录写入 JSON 字符串，导出读取原样 round-trip', async () => {
    await repository.insertStory(makeStory({ preferredTags: ['勇气', '好奇心'] }), [
      makeIllustration(),
    ])

    expect(
      db.prepare('SELECT preferred_tags_json FROM stories WHERE id = ?').get('story-a'),
    ).toEqual({ preferred_tags_json: '["勇气","好奇心"]' })
    const records = await repository.listAllForExport()
    expect(records[0]?.story.preferredTags).toEqual(['勇气', '好奇心'])
  })

  it('无方向写 NULL，读回 null', async () => {
    await repository.insertStory(makeStory(), [makeIllustration()])

    expect(
      db.prepare('SELECT preferred_tags_json FROM stories WHERE id = ?').get('story-a'),
    ).toEqual({ preferred_tags_json: null })
    const records = await repository.listAllForExport()
    expect(records[0]?.story.preferredTags).toBeNull()
  })

  it('坏 JSON 一律视为 E_DB：导出读取方向列', async () => {
    await repository.insertStory(makeStory({ preferredTags: ['勇气'] }), [makeIllustration()])
    db.prepare("UPDATE stories SET preferred_tags_json = 'not-json' WHERE id = ?").run('story-a')

    await expect(repository.listAllForExport()).rejects.toMatchObject({ code: 'E_DB' })
  })
})

describe('约束与级联', () => {
  it('重复故事 id 被拒绝，已有故事不被覆盖', async () => {
    await repository.insertStory(makeStory(), [makeIllustration()])

    await expect(
      repository.insertStory(makeStory({ title: '重复写入' }), [
        makeIllustration({ fileName: 'x.png' }),
      ]),
    ).rejects.toMatchObject({ code: 'E_DB' })

    expect((await repository.load('story-a')).title).toBe('雪地里的围巾')
  })

  it('同 (story_id, scene_index) 重复插入失败并整篇回滚', async () => {
    await expect(
      repository.insertStory(makeStory(), [
        makeIllustration({ sceneIndex: 0, afterParagraph: 1 }),
        makeIllustration({ sceneIndex: 0, afterParagraph: 2 }),
      ]),
    ).rejects.toMatchObject({ code: 'E_DB' })

    expect(await repository.exists('story-a')).toBe(false)
  })

  it('同 (story_id, after_paragraph) 重复插入失败并整篇回滚', async () => {
    await expect(
      repository.insertStory(makeStory(), [
        makeIllustration({ sceneIndex: 0, afterParagraph: 1 }),
        makeIllustration({ sceneIndex: 1, afterParagraph: 1 }),
      ]),
    ).rejects.toMatchObject({ code: 'E_DB' })

    expect(await repository.exists('story-a')).toBe(false)
  })

  it('删除故事时插图级联删除', async () => {
    await repository.insertStory(makeStory(), [
      makeIllustration({ sceneIndex: 0, afterParagraph: 1 }),
      makeIllustration({ sceneIndex: 1, afterParagraph: 3, fileName: '1.png' }),
    ])

    db.prepare('DELETE FROM stories WHERE id = ?').run('story-a')

    expect(await repository.exists('story-a')).toBe(false)
    expect(db.prepare('SELECT COUNT(*) AS count FROM story_illustrations').get()).toEqual({
      count: 0,
    })
  })
})

describe('deleteStory', () => {
  it('删除故事行并级联删除插图行，其他故事不受影响', async () => {
    await seedTwoStories()

    await repository.deleteStory('story-a')

    expect(await repository.exists('story-a')).toBe(false)
    expect(await repository.exists('story-b')).toBe(true)
    expect(db.prepare('SELECT story_id FROM story_illustrations ORDER BY story_id').all()).toEqual([
      { story_id: 'story-b' },
    ])
    expect((await repository.list({})).map((summary) => summary.id)).toEqual(['story-b'])
    await expect(repository.load('story-a')).rejects.toMatchObject({ code: 'E_NOT_FOUND' })
  })

  it('未知 id 抛 E_NOT_FOUND，不误删其他故事', async () => {
    await seedTwoStories()

    await expect(repository.deleteStory('story-missing')).rejects.toMatchObject({
      code: 'E_NOT_FOUND',
      message: '故事不存在',
    })
    expect((await repository.list({})).map((summary) => summary.id)).toEqual(['story-b', 'story-a'])
  })

  it('重复删除同一 id 第二次抛 E_NOT_FOUND', async () => {
    await repository.insertStory(makeStory(), [makeIllustration()])

    await repository.deleteStory('story-a')
    await expect(repository.deleteStory('story-a')).rejects.toMatchObject({
      code: 'E_NOT_FOUND',
    })
  })
})

describe('错误语义', () => {
  it('load 未知 id 抛 E_NOT_FOUND', async () => {
    await expect(repository.load('story-missing')).rejects.toMatchObject({
      code: 'E_NOT_FOUND',
      message: '故事不存在',
    })
  })

  it('坏 JSON 一律视为 E_DB，不静默跳过：list 辅标签', async () => {
    await repository.insertStory(makeStory(), [makeIllustration()])
    db.prepare("UPDATE stories SET sub_tags_json = 'not-json' WHERE id = ?").run('story-a')

    await expect(repository.list({})).rejects.toMatchObject({ code: 'E_DB' })
  })

  it('坏 JSON 一律视为 E_DB：load 段落', async () => {
    await repository.insertStory(makeStory(), [makeIllustration()])
    db.prepare("UPDATE stories SET paragraphs_json = '{broken' WHERE id = ?").run('story-a')

    await expect(repository.load('story-a')).rejects.toMatchObject({ code: 'E_DB' })
  })

  it('坏 JSON 一律视为 E_DB：导出读取种子与自检', async () => {
    await repository.insertStory(makeStory(), [makeIllustration()])
    db.prepare("UPDATE stories SET seed_json = 'nope' WHERE id = ?").run('story-a')
    await expect(repository.listAllForExport()).rejects.toMatchObject({ code: 'E_DB' })

    db.prepare("UPDATE stories SET seed_json = NULL, self_check_json = 'nope' WHERE id = ?").run(
      'story-a',
    )
    await expect(repository.listAllForExport()).rejects.toMatchObject({ code: 'E_DB' })
  })
})
