import { existsSync, mkdtempSync, readFileSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import Database from 'better-sqlite3'
import { afterEach, describe, expect, it } from 'vitest'
import { ERROR_CODES } from '@core/contracts/errors'
import { createStoryRepository } from '../repositories/story-repository'
import { createIllustrationStore } from '../storage/illustration-store'
import {
  FROZEN_V1_SCHEMA_SQL,
  V1_EIGHT_TEN_ID,
  V1_EIGHT_TEN_TITLE,
  V1_EIGHT_TEN_WORD_COUNT,
  V1_IMAGE_FIXTURE_PATH,
  V1_SIX_SEVEN_ID,
  V1_SIX_SEVEN_TITLE,
  V1_SIX_SEVEN_WORD_COUNT,
  createV1Library,
} from '../../../tests/fixtures/v1-library'
import { V1_SCHEMA_SQL, runMigrations } from './migrations'
import { openDatabase } from './open-database'

/**
 * 19 号票：v1.0.0 数据升级回归（迁移 + 仓储接缝）。
 *
 * 预置库由 `tests/fixtures/v1-library.ts` 按**冻结的 v1.0.0 schema** 直接写入，
 * 含 6–7 与 8–10 两篇故事、插图行与插图文件；本文件锁定：
 * - 迁移 v2 只增加可空 `preferred_tags_json`，旧行读 NULL，故事/插图/设置零丢失；
 * - 迁移前备份 `.bak-v1` 完整可读，迁移不重写 `prompt_version`/`age_band`/字数；
 * - 真实 v2 迁移失败时回滚，不产生半迁移状态。
 */

const tempDirs: string[] = []

function makeTempDir(): string {
  const dir = mkdtempSync(join(tmpdir(), 'storiette-v1-upgrade-'))
  tempDirs.push(dir)
  return dir
}

afterEach(() => {
  for (const dir of tempDirs.splice(0)) {
    rmSync(dir, { recursive: true, force: true })
  }
})

function userVersion(db: Database.Database): number {
  return db.pragma('user_version', { simple: true }) as number
}

function tableNames(db: Database.Database): string[] {
  const rows = db
    .prepare(
      "SELECT name FROM sqlite_master WHERE type = 'table' AND name NOT LIKE 'sqlite_%' ORDER BY name",
    )
    .all() as Array<{ name: string }>
  return rows.map((row) => row.name)
}

function storyColumnNames(db: Database.Database): string[] {
  const rows = db.pragma('table_info(stories)') as Array<{ name: string }>
  return rows.map((row) => row.name)
}

function thrownCode(action: () => unknown): string | undefined {
  try {
    action()
  } catch (error) {
    return (error as { code?: string }).code
  }
  return undefined
}

/** v1.0.0 的 stories 列（备份里恰好只有这些列）。 */
const V1_STORY_COLUMNS = [
  'id',
  'created_at',
  'age_band',
  'mode',
  'inspiration',
  'seed_json',
  'title',
  'one_liner',
  'paragraphs_json',
  'visual_anchor',
  'main_tag',
  'sub_tags_json',
  'ending_form',
  'word_count',
  'text_model',
  'image_model',
  'prompt_version',
  'self_check_json',
] as const

function selectV1Stories(db: Database.Database): unknown[] {
  return db.prepare(`SELECT ${V1_STORY_COLUMNS.join(', ')} FROM stories ORDER BY id ASC`).all()
}

function selectIllustrations(db: Database.Database): unknown[] {
  return db
    .prepare(
      `SELECT story_id, scene_index, after_paragraph, description, file_name
       FROM story_illustrations ORDER BY story_id ASC, scene_index ASC`,
    )
    .all()
}

function selectSettings(db: Database.Database): unknown[] {
  return db.prepare('SELECT key, value FROM settings ORDER BY key ASC').all()
}

describe('v1.0 夹具（19 号票）', () => {
  it('冻结的 v1.0.0 schema 与当前迁移的 V1_SCHEMA_SQL 一致（防夹具漂移）', () => {
    expect(FROZEN_V1_SCHEMA_SQL).toBe(V1_SCHEMA_SQL)
  })
})

describe('v1.0 库升级到 v1.1（迁移 v2 + 仓储）', () => {
  it('预置 v1.0 库（两带故事、插图行与文件）打开后迁移只加可空列，数据零丢失', async () => {
    const root = makeTempDir()
    const fixture = createV1Library({ userDataDir: join(root, 'userData') })
    const illustrationBytes = readFileSync(V1_IMAGE_FIXTURE_PATH)

    const db = openDatabase(fixture.dbPath)
    try {
      expect(userVersion(db)).toBe(1)
      expect(storyColumnNames(db)).not.toContain('preferred_tags_json')

      runMigrations(db)

      expect(userVersion(db)).toBe(2)
      const preferredColumn = (
        db.pragma('table_info(stories)') as Array<{ name: string; type: string; notnull: number }>
      ).find((column) => column.name === 'preferred_tags_json')
      expect(preferredColumn).toMatchObject({ type: 'TEXT', notnull: 0 })

      // 旧行（含 8–10 只读值）方向为 NULL。
      const oldRows = db
        .prepare('SELECT id, preferred_tags_json FROM stories ORDER BY id ASC')
        .all() as Array<{ id: string; preferred_tags_json: string | null }>
      expect(oldRows).toEqual([
        { id: V1_SIX_SEVEN_ID, preferred_tags_json: null },
        { id: V1_EIGHT_TEN_ID, preferred_tags_json: null },
      ])

      // 迁移前备份：v1 结构、全部故事/插图/设置原样。
      const backupPath = `${fixture.dbPath}.bak-v1`
      expect(existsSync(backupPath)).toBe(true)
      expect(existsSync(`${fixture.dbPath}.bak-v0`)).toBe(false)
      const backup = new Database(backupPath, { readonly: true })
      try {
        expect(userVersion(backup)).toBe(1)
        expect(selectV1Stories(backup)).toEqual(selectV1Stories(db))
        expect(selectIllustrations(backup)).toEqual(selectIllustrations(db))
        expect(selectSettings(backup)).toEqual(selectSettings(db))
        expect(selectV1Stories(backup)).toHaveLength(2)
        expect(selectIllustrations(backup)).toHaveLength(4)
      } finally {
        backup.close()
      }

      // 不产生墓碑或任何迁移外的新表。
      expect(tableNames(db)).toEqual(['settings', 'stories', 'story_illustrations'])

      const repository = createStoryRepository(db)
      const summaries = db
        .prepare('SELECT id FROM stories ORDER BY created_at DESC, id ASC')
        .all() as Array<{ id: string }>
      expect(summaries.map((row) => row.id)).toEqual([V1_EIGHT_TEN_ID, V1_SIX_SEVEN_ID])

      // 旧 8–10 故事：70 字（低于 v1.1 三个新带硬边界），读取不做任何重校验。
      const detail = await repository.load(V1_EIGHT_TEN_ID)
      expect(detail.ageBand).toBe('8-10')
      expect(detail.wordCount).toBe(V1_EIGHT_TEN_WORD_COUNT)
      expect(detail.title).toBe(V1_EIGHT_TEN_TITLE)
      expect(detail.paragraphs).toHaveLength(3)
      expect(detail.images).toEqual([
        { sceneIndex: 0, afterParagraph: 1, url: `storiette-image://${V1_EIGHT_TEN_ID}/0.png` },
        { sceneIndex: 1, afterParagraph: 2, url: `storiette-image://${V1_EIGHT_TEN_ID}/1.png` },
      ])
    } finally {
      db.close()
    }

    // 插图文件随库保留，协议可直接读到。
    const illustrationStore = createIllustrationStore({ rootDir: fixture.userDataDir })
    expect(illustrationStore.resolveFinalPath(V1_EIGHT_TEN_ID, '0.png')).toBe(
      join(fixture.userDataDir, 'illustrations', V1_EIGHT_TEN_ID, '0.png'),
    )
    expect(readFileSync(illustrationStore.resolveFinalPath(V1_EIGHT_TEN_ID, '0.png'))).toEqual(
      illustrationBytes,
    )
    expect(readFileSync(illustrationStore.resolveFinalPath(V1_SIX_SEVEN_ID, '1.png'))).toEqual(
      illustrationBytes,
    )
  })

  it('迁移后仓储读出的旧记录：age_band/prompt_version/字数均按 v1.0 原值，方向为 null', async () => {
    const root = makeTempDir()
    const fixture = createV1Library({ userDataDir: join(root, 'userData') })
    const db = openDatabase(fixture.dbPath)
    try {
      runMigrations(db)
      const repository = createStoryRepository(db)

      const summaries = await repository.list({})
      expect(summaries.map((summary) => summary.title)).toEqual([
        V1_EIGHT_TEN_TITLE,
        V1_SIX_SEVEN_TITLE,
      ])
      expect(summaries.map((summary) => summary.wordCount)).toEqual([
        V1_EIGHT_TEN_WORD_COUNT,
        V1_SIX_SEVEN_WORD_COUNT,
      ])

      const records = await repository.listAllForExport()
      expect(records.map((record) => record.story.id)).toEqual([V1_EIGHT_TEN_ID, V1_SIX_SEVEN_ID])
      for (const { story } of records) {
        expect(story.promptVersion).toBe('1')
        expect(story.preferredTags).toBeNull()
      }
      expect(records[0]?.story.ageBand).toBe('8-10')
      expect(records[1]?.story.ageBand).toBe('6-7')
      expect(records[0]?.illustrations).toHaveLength(2)
      expect(records[1]?.illustrations).toHaveLength(2)

      const detail = await repository.load(V1_EIGHT_TEN_ID)
      expect(detail.ageBand).toBe('8-10')
      expect(detail.images).toHaveLength(2)
    } finally {
      db.close()
    }
  })

  it('真实 v2 迁移失败（列已存在）回滚：不产生半迁移状态，故事与插图原样、user_version 停在 1', () => {
    const root = makeTempDir()
    const fixture = createV1Library({ userDataDir: join(root, 'userData') })

    // 模拟半迁移库：v1 结构里已有同名列但 user_version 仍是 1。
    const partial = openDatabase(fixture.dbPath)
    partial.exec('ALTER TABLE stories ADD COLUMN preferred_tags_json TEXT')
    expect(userVersion(partial)).toBe(1)
    const beforeStories = selectV1Stories(partial)
    const beforeIllustrations = selectIllustrations(partial)
    partial.close()

    const db = openDatabase(fixture.dbPath)
    try {
      expect(thrownCode(() => runMigrations(db))).toBe(ERROR_CODES.db)
      expect(userVersion(db)).toBe(1)
      expect(selectV1Stories(db)).toEqual(beforeStories)
      expect(selectIllustrations(db)).toEqual(beforeIllustrations)
      // 不产生半迁移状态：只有那一个外部加入的可空列，没有别的结构变化。
      expect(storyColumnNames(db)).toEqual([...V1_STORY_COLUMNS, 'preferred_tags_json'])
    } finally {
      db.close()
    }

    // 失败前已按现有机制备份为 v1。
    const backup = new Database(`${fixture.dbPath}.bak-v1`, { readonly: true })
    try {
      expect(userVersion(backup)).toBe(1)
      expect(selectV1Stories(backup)).toEqual(beforeStories)
      expect(selectIllustrations(backup)).toEqual(beforeIllustrations)
    } finally {
      backup.close()
    }
  })
})
