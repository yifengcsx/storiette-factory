import { rmSync } from 'node:fs'
import type Database from 'better-sqlite3'
import { ERROR_CODES } from '@core/contracts/errors'
import { databaseError } from './open-database'

/**
 * spec §2.5：迁移是只进不退的有序数组；初始 `user_version = 1`。
 * 从 v2 起，执行迁移前把库复制为 `library.db.bak-v<old>`。
 */
export interface Migration {
  version: number
  up(db: Database.Database): void
}

/** spec §2.2 的 v1 初始 schema，逐字复制；不要在此加入 CHECK 约束。 */
export const V1_SCHEMA_SQL = `CREATE TABLE stories (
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

export const MIGRATIONS: readonly Migration[] = [
  {
    version: 1,
    up: (db) => {
      db.exec(V1_SCHEMA_SQL)
    },
  },
  {
    // spec §4：随机惊喜主题方向；旧行 NULL（只读旧值），新故事按需写入。
    version: 2,
    up: (db) => {
      db.exec('ALTER TABLE stories ADD COLUMN preferred_tags_json TEXT')
    },
  },
]

/**
 * 按 `version` 升序执行尚未应用的迁移。
 *
 * - 每项迁移连同 `PRAGMA user_version` 在同一事务内完成，`user_version` 是最后一步；
 * - `user_version = 0` 表示首次建库，不做备份；已有库升级前备份为 `.bak-v<old>`；
 * - 库版本高于代码支持的迁移时抛 `E_DB`，不降级、不清空。
 */
export function runMigrations(
  db: Database.Database,
  migrations: readonly Migration[] = MIGRATIONS,
): void {
  const ordered = [...migrations].sort((left, right) => left.version - right.version)

  for (const migration of ordered) {
    if (!Number.isInteger(migration.version) || migration.version < 1) {
      throw databaseError('故事库迁移定义无效')
    }
  }
  for (let index = 1; index < ordered.length; index += 1) {
    if (ordered[index].version === ordered[index - 1].version) {
      throw databaseError('故事库迁移定义重复')
    }
  }

  let current = readUserVersion(db)
  /*
   * 「首次建库」按本次运行开始前的版本判定：从 0 一次建到最新版（v1→v2 链）
   * 全程不备份；只有运行前已是 v1+ 的旧库才在每步迁移前备份。
   */
  const startingVersion = current
  const latestVersion = ordered.length === 0 ? 0 : ordered[ordered.length - 1].version
  if (current > latestVersion) {
    throw databaseError('故事库版本高于当前应用支持的版本，请升级应用')
  }

  for (const migration of ordered) {
    if (migration.version <= current) {
      continue
    }
    if (startingVersion >= 1) {
      backupDatabase(db, current)
    }
    applyMigration(db, migration)
    current = migration.version
  }
}

function readUserVersion(db: Database.Database): number {
  try {
    return db.pragma('user_version', { simple: true }) as number
  } catch {
    throw databaseError('无法读取故事库版本')
  }
}

function applyMigration(db: Database.Database, migration: Migration): void {
  try {
    db.transaction(() => {
      migration.up(db)
      db.pragma(`user_version = ${migration.version}`)
    })()
  } catch (error) {
    if ((error as { code?: string }).code === ERROR_CODES.db) {
      throw error
    }
    throw databaseError('故事库升级失败')
  }
}

function backupDatabase(db: Database.Database, oldVersion: number): void {
  if (db.memory) {
    return
  }

  const backupPath = `${db.name}.bak-v${oldVersion}`
  try {
    rmSync(backupPath, { force: true })
    // VACUUM INTO 生成含 WAL 未检查点数据的一致快照，且可绑定参数、不拼接路径。
    db.prepare('VACUUM INTO ?').run(backupPath)
  } catch {
    throw databaseError('故事库备份失败，已停止升级')
  }
}
