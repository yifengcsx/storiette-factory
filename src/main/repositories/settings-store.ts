import type Database from 'better-sqlite3'
import type { SettingsStore } from '@core/contracts/ports'

/**
 * 设置键值的 SQLite 实现（spec §2.4）。
 *
 * 只负责字符串原样存取：类型转换、默认值与密钥加解密都由
 * SettingsService（21 号票）合并；迁移不预填默认值。
 */
export function createSettingsStore(db: Database.Database): SettingsStore {
  const selectValue = db.prepare('SELECT value FROM settings WHERE key = ?')
  const upsertValue = db.prepare(
    'INSERT INTO settings (key, value) VALUES (?, ?) ON CONFLICT(key) DO UPDATE SET value = excluded.value',
  )
  const selectAll = db.prepare('SELECT key, value FROM settings ORDER BY key')
  const deleteValue = db.prepare('DELETE FROM settings WHERE key = ?')

  return {
    async get(key: string): Promise<string | null> {
      const row = selectValue.get(key) as { value: string } | undefined
      return row?.value ?? null
    },
    async set(key: string, value: string): Promise<void> {
      upsertValue.run(key, value)
    },
    async delete(key: string): Promise<void> {
      deleteValue.run(key)
    },
    async all(): Promise<Record<string, string>> {
      const rows = selectAll.all() as Array<{ key: string; value: string }>
      return Object.fromEntries(rows.map((row) => [row.key, row.value]))
    },
  }
}
