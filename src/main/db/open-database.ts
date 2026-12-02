import Database from 'better-sqlite3'
import { ERROR_CODES, serviceError } from '@core/contracts/errors'

/**
 * spec §2.3 / §2.5：打开 `<userData>/library.db`，启动时开启 WAL 与外键。
 *
 * 打开失败抛 `E_DB`：不自动重建、不清空、不换新库，由上层显示阻塞错误。
 */
export function openDatabase(filePath: string): Database.Database {
  let db: Database.Database | null = null

  try {
    db = new Database(filePath)
    db.pragma('journal_mode = WAL')
    db.pragma('foreign_keys = ON')
    return db
  } catch {
    try {
      db?.close()
    } catch {
      // 关闭失败不覆盖原始打开错误。
    }
    throw databaseError('无法打开故事库')
  }
}

/** 构造可抛出的 `E_DB`；保留契约的错误码与中文文案。 */
export function databaseError(message: string): Error {
  return Object.assign(new Error(message), serviceError(ERROR_CODES.db, message))
}
