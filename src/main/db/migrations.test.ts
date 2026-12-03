import { existsSync, mkdtempSync, readdirSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import Database from 'better-sqlite3'
import { afterEach, describe, expect, it } from 'vitest'
import { ERROR_CODES } from '@core/contracts/errors'
import { openDatabase } from './open-database'
import { MIGRATIONS, runMigrations, type Migration } from './migrations'

interface TableInfoRow {
  name: string
  type: string
  notnull: number
  pk: number
}

interface ForeignKeyRow {
  table: string
  from: string
  to: string
  on_delete: string
}

const tempDirs: string[] = []

function makeTempDir(): string {
  const dir = mkdtempSync(join(tmpdir(), 'storiette-migrate-'))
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

function tableInfo(db: Database.Database, table: string): TableInfoRow[] {
  return db.pragma(`table_info(${table})`) as TableInfoRow[]
}

function thrownCode(action: () => unknown): string | undefined {
  try {
    action()
  } catch (error) {
    return (error as { code?: string }).code
  }
  return undefined
}

describe('初始迁移 v1（spec §2.2）', () => {
  it('建三表与排序索引，且 user_version 最后写为最新版本', () => {
    const db = openDatabase(':memory:')
    runMigrations(db)

    const objects = db
      .prepare("SELECT type, name FROM sqlite_master WHERE name NOT LIKE 'sqlite_%' ORDER BY name")
      .all() as Array<{ type: string; name: string }>

    expect(objects).toEqual([
      { type: 'index', name: 'idx_stories_created_at' },
      { type: 'table', name: 'settings' },
      { type: 'table', name: 'stories' },
      { type: 'table', name: 'story_illustrations' },
    ])
    expect(userVersion(db)).toBe(2)
    db.close()
  })

  it('stories 列名、类型、可空与主键逐项对齐 spec §2.1（含 v2 方向列）', () => {
    const db = openDatabase(':memory:')
    runMigrations(db)

    const columns = tableInfo(db, 'stories').map(({ name, type, notnull, pk }) => ({
      name,
      type,
      notnull,
      pk,
    }))

    expect(columns).toEqual([
      { name: 'id', type: 'TEXT', notnull: 0, pk: 1 },
      { name: 'created_at', type: 'TEXT', notnull: 1, pk: 0 },
      { name: 'age_band', type: 'TEXT', notnull: 1, pk: 0 },
      { name: 'mode', type: 'TEXT', notnull: 1, pk: 0 },
      { name: 'inspiration', type: 'TEXT', notnull: 0, pk: 0 },
      { name: 'seed_json', type: 'TEXT', notnull: 0, pk: 0 },
      { name: 'title', type: 'TEXT', notnull: 1, pk: 0 },
      { name: 'one_liner', type: 'TEXT', notnull: 1, pk: 0 },
      { name: 'paragraphs_json', type: 'TEXT', notnull: 1, pk: 0 },
      { name: 'visual_anchor', type: 'TEXT', notnull: 1, pk: 0 },
      { name: 'main_tag', type: 'TEXT', notnull: 1, pk: 0 },
      { name: 'sub_tags_json', type: 'TEXT', notnull: 1, pk: 0 },
      { name: 'ending_form', type: 'TEXT', notnull: 1, pk: 0 },
      { name: 'word_count', type: 'INTEGER', notnull: 1, pk: 0 },
      { name: 'text_model', type: 'TEXT', notnull: 1, pk: 0 },
      { name: 'image_model', type: 'TEXT', notnull: 1, pk: 0 },
      { name: 'prompt_version', type: 'TEXT', notnull: 1, pk: 0 },
      { name: 'self_check_json', type: 'TEXT', notnull: 1, pk: 0 },
      { name: 'preferred_tags_json', type: 'TEXT', notnull: 0, pk: 0 },
    ])
    db.close()
  })

  it('story_illustrations 复合主键、外键级联与锚点唯一约束', () => {
    const db = openDatabase(':memory:')
    runMigrations(db)

    const columns = tableInfo(db, 'story_illustrations').map(({ name, type, notnull, pk }) => ({
      name,
      type,
      notnull,
      pk,
    }))
    expect(columns).toEqual([
      { name: 'story_id', type: 'TEXT', notnull: 1, pk: 1 },
      { name: 'scene_index', type: 'INTEGER', notnull: 1, pk: 2 },
      { name: 'after_paragraph', type: 'INTEGER', notnull: 1, pk: 0 },
      { name: 'description', type: 'TEXT', notnull: 1, pk: 0 },
      { name: 'file_name', type: 'TEXT', notnull: 1, pk: 0 },
    ])

    const foreignKeys = db.pragma('foreign_key_list(story_illustrations)') as ForeignKeyRow[]
    expect(foreignKeys).toHaveLength(1)
    expect({
      table: foreignKeys[0].table,
      from: foreignKeys[0].from,
      to: foreignKeys[0].to,
      on_delete: foreignKeys[0].on_delete,
    }).toEqual({ table: 'stories', from: 'story_id', to: 'id', on_delete: 'CASCADE' })

    const indexes = db.pragma('index_list(story_illustrations)') as Array<{
      name: string
      unique: number
      origin: string
    }>
    const uniqueColumnSets = indexes
      .filter((index) => index.unique === 1)
      .map((index) =>
        (db.pragma(`index_info(${index.name})`) as Array<{ name: string }>).map(
          (column) => column.name,
        ),
      )
    expect(uniqueColumnSets).toContainEqual(['story_id', 'after_paragraph'])
    db.close()
  })

  it('settings 为字符串键值表', () => {
    const db = openDatabase(':memory:')
    runMigrations(db)

    expect(
      tableInfo(db, 'settings').map(({ name, type, notnull, pk }) => ({ name, type, notnull, pk })),
    ).toEqual([
      { name: 'key', type: 'TEXT', notnull: 0, pk: 1 },
      { name: 'value', type: 'TEXT', notnull: 1, pk: 0 },
    ])
    db.close()
  })

  it('重复执行只进不退：不重复建表、不产生备份', () => {
    const dir = makeTempDir()
    const filePath = join(dir, 'library.db')
    const db = openDatabase(filePath)

    runMigrations(db)
    runMigrations(db)

    expect(userVersion(db)).toBe(2)
    expect(existsSync(`${filePath}.bak-v0`)).toBe(false)
    db.close()
  })
})

describe('迁移 v2：preferred_tags_json（spec §4）', () => {
  const INSERT_V1_STORY_SQL = `INSERT INTO stories (
    id, created_at, age_band, mode, title, one_liner, paragraphs_json, visual_anchor,
    main_tag, sub_tags_json, ending_form, word_count, text_model, image_model,
    prompt_version, self_check_json
  ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`

  function insertV1Story(db: Database.Database): void {
    db.prepare(INSERT_V1_STORY_SQL).run(
      'old-story',
      '2026-12-01T10:00:00.000Z',
      '8-10',
      'inspiration',
      '旧故事',
      '升级前写入的故事',
      '["第一段。"]',
      '旧视觉锚',
      '友谊',
      '["分享"]',
      '物件式',
      10,
      'model',
      'wan2.7-image',
      '1',
      '{}',
    )
  }

  it('v1 库升级到 v2：新增 nullable 列，旧行 NULL，并先备份 .bak-v1', () => {
    const dir = makeTempDir()
    const filePath = join(dir, 'library.db')
    const db = openDatabase(filePath)
    runMigrations(db, [MIGRATIONS[0]])
    insertV1Story(db)

    runMigrations(db)

    expect(userVersion(db)).toBe(2)
    const column = tableInfo(db, 'stories').find(({ name }) => name === 'preferred_tags_json')
    expect(column).toMatchObject({ type: 'TEXT', notnull: 0 })
    expect(
      db.prepare('SELECT preferred_tags_json FROM stories WHERE id = ?').get('old-story'),
    ).toEqual({ preferred_tags_json: null })

    const backupPath = `${filePath}.bak-v1`
    expect(existsSync(backupPath)).toBe(true)
    const backup = new Database(backupPath, { readonly: true })
    expect(userVersion(backup)).toBe(1)
    expect(
      backup
        .prepare(
          "SELECT COUNT(*) AS count FROM pragma_table_info('stories') WHERE name = 'preferred_tags_json'",
        )
        .get(),
    ).toEqual({ count: 0 })
    expect(backup.prepare('SELECT title FROM stories WHERE id = ?').get('old-story')).toEqual({
      title: '旧故事',
    })
    backup.close()
    db.close()
  })

  it('全新库一次建到 v2，不产生任何备份（含链中 v1→v2）', () => {
    const dir = makeTempDir()
    const filePath = join(dir, 'library.db')
    const db = openDatabase(filePath)

    runMigrations(db)

    expect(userVersion(db)).toBe(2)
    const backups = readdirSync(dir).filter((name) => name.startsWith('library.db.bak-'))
    expect(backups).toEqual([])
    db.close()
  })
})

describe('迁移顺序、备份与失败', () => {
  const v1: Migration = {
    version: 1,
    up: (db) => {
      db.exec('CREATE TABLE first_table (id INTEGER PRIMARY KEY)')
    },
  }
  const v2: Migration = {
    version: 2,
    up: (db) => {
      db.exec('CREATE TABLE second_table (id INTEGER PRIMARY KEY)')
    },
  }

  it('按 version 升序执行，与数组顺序无关', () => {
    const db = openDatabase(':memory:')
    const order: number[] = []
    const recording = (migration: Migration): Migration => ({
      version: migration.version,
      up: (database) => {
        order.push(migration.version)
        migration.up(database)
      },
    })

    runMigrations(db, [recording(v2), recording(v1)])

    expect(order).toEqual([1, 2])
    expect(userVersion(db)).toBe(2)
    db.close()
  })

  it('v2+ 迁移前复制 library.db.bak-v<old>，备份含迁移前数据', () => {
    const dir = makeTempDir()
    const filePath = join(dir, 'library.db')
    const db = openDatabase(filePath)
    runMigrations(db, [MIGRATIONS[0]])
    db.prepare('INSERT INTO settings (key, value) VALUES (?, ?)').run('reader.fontSize', 'l')

    runMigrations(db, [MIGRATIONS[0], v2])

    const backupPath = `${filePath}.bak-v1`
    expect(existsSync(backupPath)).toBe(true)
    const backup = new Database(backupPath, { readonly: true })
    expect(userVersion(backup)).toBe(1)
    expect(
      backup.prepare('SELECT value FROM settings WHERE key = ?').get('reader.fontSize'),
    ).toEqual({ value: 'l' })
    expect(
      backup
        .prepare("SELECT COUNT(*) AS count FROM sqlite_master WHERE name = 'second_table'")
        .get(),
    ).toEqual({ count: 0 })
    backup.close()

    expect(userVersion(db)).toBe(2)
    db.close()
  })

  it('迁移失败回滚事务并抛 E_DB，user_version 停在旧值', () => {
    const db = openDatabase(':memory:')
    runMigrations(db, [v1])

    const failing: Migration = {
      version: 2,
      up: (database) => {
        database.exec('CREATE TABLE half_done (id INTEGER PRIMARY KEY)')
        throw new Error('migration boom')
      },
    }

    expect(thrownCode(() => runMigrations(db, [v1, failing]))).toBe(ERROR_CODES.db)
    expect(userVersion(db)).toBe(1)
    expect(
      db.prepare("SELECT COUNT(*) AS count FROM sqlite_master WHERE name = 'half_done'").get(),
    ).toEqual({ count: 0 })
    db.close()
  })

  it('库版本高于应用支持的迁移时抛 E_DB，不动数据', () => {
    const db = openDatabase(':memory:')
    runMigrations(db, [MIGRATIONS[0]])
    db.prepare('INSERT INTO settings (key, value) VALUES (?, ?)').run('text.model', 'm1')
    db.pragma('user_version = 5')

    expect(thrownCode(() => runMigrations(db, [MIGRATIONS[0]]))).toBe(ERROR_CODES.db)
    expect(userVersion(db)).toBe(5)
    expect(db.prepare('SELECT COUNT(*) AS count FROM settings').get()).toEqual({ count: 1 })
    db.close()
  })

  it('默认迁移链从 v1 开始，覆盖到最新版本', () => {
    expect(MIGRATIONS.map((migration) => migration.version)).toEqual([1, 2])

    const db = openDatabase(':memory:')
    runMigrations(db)
    expect(userVersion(db)).toBe(2)
    db.close()
  })
})
