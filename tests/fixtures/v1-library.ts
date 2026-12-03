import Database from 'better-sqlite3'
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { SAMPLE_PARAGRAPHS } from '../e2e/story-fixture'

/**
 * v1.0.0 书架夹具（19 号票）。
 *
 * 用**冻结的 v1.0.0 schema**（tag `v1.0.0` 的 `V1_SCHEMA_SQL`，无
 * `preferred_tags_json`）直接写 `<userData>/library.db` 与插图文件，模拟
 * 「用户从 v1.0.0 升级」的真实起点；不让夹具跟随当前迁移代码漂移。
 *
 * 两篇故事覆盖 v1.0 的全部年龄带：6–7（381 字样张）与只读旧值 8–10
 * （70 字，低于 v1.1 三个新带的全部硬边界，用于证明升级后不重新校验）。
 * 单元测试（迁移/仓储）与 E2E（真实 Electron 启动）共用本夹具。
 */

/** v1.0.0 发布的初始 schema，逐字冻结；不得加入 v1.1 的 preferred_tags_json。 */
export const FROZEN_V1_SCHEMA_SQL = `CREATE TABLE stories (
  id               TEXT PRIMARY KEY,
  created_at       TEXT NOT NULL,
  age_band         TEXT NOT NULL,
  mode             TEXT NOT NULL,
  inspiration      TEXT,
  seed_json        TEXT,
  title            TEXT NOT NULL,
  one_liner        TEXT NOT NULL,
  paragraphs_json  TEXT NOT NULL,
  visual_anchor    TEXT NOT NULL,
  main_tag         TEXT NOT NULL,
  sub_tags_json    TEXT NOT NULL,
  ending_form      TEXT NOT NULL,
  word_count       INTEGER NOT NULL,
  text_model       TEXT NOT NULL,
  image_model      TEXT NOT NULL,
  prompt_version   TEXT NOT NULL,
  self_check_json  TEXT NOT NULL
);

CREATE INDEX idx_stories_created_at ON stories(created_at DESC);

CREATE TABLE story_illustrations (
  story_id        TEXT NOT NULL REFERENCES stories(id) ON DELETE CASCADE,
  scene_index     INTEGER NOT NULL,
  after_paragraph INTEGER NOT NULL,
  description     TEXT NOT NULL,
  file_name       TEXT NOT NULL,
  PRIMARY KEY (story_id, scene_index),
  UNIQUE (story_id, after_paragraph)
);

CREATE TABLE settings (
  key   TEXT PRIMARY KEY,
  value TEXT NOT NULL
);
`

export const V1_SIX_SEVEN_ID = 'v1-story-6-7'
export const V1_EIGHT_TEN_ID = 'v1-story-8-10'
export const V1_SIX_SEVEN_TITLE = '雪夜提灯'
export const V1_EIGHT_TEN_TITLE = '想飞的小猪'
export const V1_SIX_SEVEN_WORD_COUNT = 381
export const V1_EIGHT_TEN_WORD_COUNT = 70
export const V1_IMAGE_FIXTURE_PATH = join(process.cwd(), 'tests', 'fixtures', 'scene-800x600.png')

export interface V1IllustrationFixture {
  sceneIndex: number
  afterParagraph: number
  description: string
  fileName: string
}

export interface V1StoryFixture {
  id: string
  createdAt: string
  ageBand: '6-7' | '8-10'
  mode: 'surprise' | 'inspiration'
  inspiration: string | null
  seed: { mainTag: string; character: string; scene: string; object: string } | null
  title: string
  oneLiner: string
  paragraphs: readonly string[]
  visualAnchor: string
  mainTag: string
  subTags: readonly string[]
  endingForm: string
  wordCount: number
  textModel: string
  imageModel: string
  promptVersion: string
  selfCheck: unknown
  illustrations: readonly V1IllustrationFixture[]
}

const SELF_CHECK = {
  scores: { ageFit: 5, aftertaste: 4, childlikeLanguage: 5, structure: 4 },
  weakest: '回味还可以再轻一点',
  resemblance: '无',
  adaptationNote: '原创故事，未改编任何既有作品。',
}

/** 6–7 岁旧故事：381 字，两处插图（v1.0 的 word_count 与正文同口径）。 */
const SIX_SEVEN_STORY: V1StoryFixture = {
  id: V1_SIX_SEVEN_ID,
  createdAt: '2026-05-20T09:00:00.000Z',
  ageBand: '6-7',
  mode: 'surprise',
  inspiration: null,
  seed: { mainTag: '勇气', character: '小狐狸阿橙', scene: '雪夜森林', object: '小灯笼' },
  title: V1_SIX_SEVEN_TITLE,
  oneLiner: '小狐狸把一盏灯笼送上了屋顶。',
  paragraphs: [...SAMPLE_PARAGRAPHS],
  visualAnchor: '围着红围巾的小狐狸阿橙，提一盏暖黄的小灯笼，雪夜森林',
  mainTag: '勇气',
  subTags: ['怕与安全感'],
  endingForm: '回归式',
  wordCount: V1_SIX_SEVEN_WORD_COUNT,
  textModel: 'deepseek-v4-flash',
  imageModel: 'wan2.7-image',
  promptVersion: '1',
  selfCheck: SELF_CHECK,
  illustrations: [
    {
      sceneIndex: 0,
      afterParagraph: 4,
      description: '小狐狸阿橙在雪地里举起暖黄的小灯笼',
      fileName: '0.png',
    },
    {
      sceneIndex: 1,
      afterParagraph: 7,
      description: '小兔子背着邮包，在屋顶上等信',
      fileName: '1.png',
    },
  ],
}

/** 8–10 旧故事：正文仅 70 个汉字，低于 v1.1 三个新带的全部硬边界。 */
const EIGHT_TEN_STORY: V1StoryFixture = {
  id: V1_EIGHT_TEN_ID,
  createdAt: '2026-06-02T08:30:00.000Z',
  ageBand: '8-10',
  mode: 'inspiration',
  inspiration: '一只想学飞的小猪',
  seed: null,
  title: V1_EIGHT_TEN_TITLE,
  oneLiner: '小猪用一只红气球飞上了屋顶。',
  paragraphs: [
    '小猪阿圆捡到一只红气球，它想：要是能飞起来就好了。',
    '它把气球系在背上，轻轻一跳，真的离开了地面，风把耳朵吹得呼啦响。',
    '屋顶上的小猫看见了，笑着说：“你飞得比风筝还稳。”',
  ],
  visualAnchor: '圆滚滚的小猪阿圆，背着一只红气球，屋顶与天空',
  mainTag: '好奇心',
  subTags: ['勇气'],
  endingForm: '转化式',
  wordCount: V1_EIGHT_TEN_WORD_COUNT,
  textModel: 'deepseek-v4-flash',
  imageModel: 'wan2.7-image',
  promptVersion: '1',
  selfCheck: SELF_CHECK,
  illustrations: [
    {
      sceneIndex: 0,
      afterParagraph: 1,
      description: '小猪阿圆背着一只红气球跳起来',
      fileName: '0.png',
    },
    {
      sceneIndex: 1,
      afterParagraph: 2,
      description: '小猫在屋顶上看着飞起来的小猪',
      fileName: '1.png',
    },
  ],
}

export const V1_LIBRARY_STORIES: readonly V1StoryFixture[] = [SIX_SEVEN_STORY, EIGHT_TEN_STORY]

/** v1.0 设置行：其中 `studio.lastAgeBand` 是 v1.1 不再读取的旧键，升级须保留。 */
export const V1_LIBRARY_SETTINGS: Readonly<Record<string, string>> = {
  'studio.lastAgeBand': '8-10',
  'reader.fontSize': 'l',
}

const INSERT_STORY_SQL = `INSERT INTO stories (
  id, created_at, age_band, mode, inspiration, seed_json, title, one_liner,
  paragraphs_json, visual_anchor, main_tag, sub_tags_json, ending_form, word_count,
  text_model, image_model, prompt_version, self_check_json
) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`

export interface V1LibraryFixture {
  userDataDir: string
  dbPath: string
  stories: readonly V1StoryFixture[]
  settings: Readonly<Record<string, string>>
}

export interface CreateV1LibraryOptions {
  /** 应用数据根（真实启动时即 `STORIETTE_USER_DATA_DIR`）。 */
  userDataDir: string
  stories?: readonly V1StoryFixture[]
  settings?: Readonly<Record<string, string>>
  /** 插图字节；默认读 800×600 的 E2E 样图（真实可解码 PNG）。 */
  imageBytes?: Buffer
}

/**
 * 写出一个 v1.0.0 故事库：`library.db`（`user_version = 1`）、故事行、
 * 插图行与 `<userData>/illustrations/<storyId>/<fileName>` 文件。
 */
export function createV1Library(options: CreateV1LibraryOptions): V1LibraryFixture {
  const { userDataDir } = options
  const stories = options.stories ?? V1_LIBRARY_STORIES
  const settings = options.settings ?? V1_LIBRARY_SETTINGS
  const imageBytes = options.imageBytes ?? readFileSync(V1_IMAGE_FIXTURE_PATH)
  const dbPath = join(userDataDir, 'library.db')

  mkdirSync(userDataDir, { recursive: true })
  const db = new Database(dbPath)
  try {
    db.exec(FROZEN_V1_SCHEMA_SQL)
    const insertStory = db.prepare(INSERT_STORY_SQL)
    const insertIllustration = db.prepare(
      `INSERT INTO story_illustrations (story_id, scene_index, after_paragraph, description, file_name)
       VALUES (?, ?, ?, ?, ?)`,
    )
    const insertSetting = db.prepare('INSERT INTO settings (key, value) VALUES (?, ?)')

    db.transaction(() => {
      for (const story of stories) {
        insertStory.run(
          story.id,
          story.createdAt,
          story.ageBand,
          story.mode,
          story.inspiration,
          story.seed === null ? null : JSON.stringify(story.seed),
          story.title,
          story.oneLiner,
          JSON.stringify(story.paragraphs),
          story.visualAnchor,
          story.mainTag,
          JSON.stringify(story.subTags),
          story.endingForm,
          story.wordCount,
          story.textModel,
          story.imageModel,
          story.promptVersion,
          JSON.stringify(story.selfCheck),
        )
        for (const illustration of story.illustrations) {
          insertIllustration.run(
            story.id,
            illustration.sceneIndex,
            illustration.afterParagraph,
            illustration.description,
            illustration.fileName,
          )
        }
      }
      for (const [key, value] of Object.entries(settings)) {
        insertSetting.run(key, value)
      }
    })()
    db.pragma('user_version = 1')
  } finally {
    db.close()
  }

  for (const story of stories) {
    for (const illustration of story.illustrations) {
      const target = join(userDataDir, 'illustrations', story.id, illustration.fileName)
      mkdirSync(dirname(target), { recursive: true })
      writeFileSync(target, imageBytes)
    }
  }

  return { userDataDir, dbPath, stories, settings }
}
