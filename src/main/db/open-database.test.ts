import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, describe, expect, it } from 'vitest'
import { ERROR_CODES } from '@core/contracts/errors'
import { openDatabase } from './open-database'

const tempDirs: string[] = []

function makeTempDir(): string {
  const dir = mkdtempSync(join(tmpdir(), 'storiette-db-'))
  tempDirs.push(dir)
  return dir
}

afterEach(() => {
  for (const dir of tempDirs.splice(0)) {
    rmSync(dir, { recursive: true, force: true })
  }
})

function thrownCode(action: () => unknown): string | undefined {
  try {
    action()
  } catch (error) {
    return (error as { code?: string }).code
  }
  return undefined
}

describe('openDatabase', () => {
  it('打开指定文件并启用 WAL 与外键', () => {
    const db = openDatabase(join(makeTempDir(), 'library.db'))

    expect(db.pragma('journal_mode', { simple: true })).toBe('wal')
    expect(db.pragma('foreign_keys', { simple: true })).toBe(1)
    db.close()
  })

  it('打开失败抛 E_DB，不自动重建、不清空', () => {
    const missingParent = join(makeTempDir(), 'missing', 'library.db')

    expect(thrownCode(() => openDatabase(missingParent))).toBe(ERROR_CODES.db)
  })
})
