import type Database from 'better-sqlite3'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { runMigrations } from '../db/migrations'
import { openDatabase } from '../db/open-database'
import { createSettingsStore } from './settings-store'

let db: Database.Database

beforeEach(() => {
  db = openDatabase(':memory:')
  runMigrations(db)
})

afterEach(() => {
  db.close()
})

describe('SettingsStore', () => {
  it('迁移不预填默认值：未写入的键读取为 null', async () => {
    const store = createSettingsStore(db)

    expect(db.prepare('SELECT COUNT(*) AS count FROM settings').get()).toEqual({ count: 0 })
    expect(await store.get('reader.fontSize')).toBeNull()
    expect(await store.all()).toEqual({})
  })

  it('set 后 get 读回原字符串，再次 set 覆盖', async () => {
    const store = createSettingsStore(db)

    await store.set('reader.fontSize', 'l')
    expect(await store.get('reader.fontSize')).toBe('l')

    await store.set('reader.fontSize', 's')
    expect(await store.get('reader.fontSize')).toBe('s')
  })

  it('值按字符串原样存取（含空串与密文形态）', async () => {
    const store = createSettingsStore(db)

    await store.set('text.baseUrl', '')
    await store.set('text.apiKey', 'enc:v1:YWJj')

    expect(await store.get('text.baseUrl')).toBe('')
    expect(await store.get('text.apiKey')).toBe('enc:v1:YWJj')
  })

  it('all 只返回已存在的键，不含未写入的默认键', async () => {
    const store = createSettingsStore(db)

    await store.set('reader.nightMode', '1')
    await store.set('studio.lastAgeBand', '8-10')

    expect(await store.all()).toEqual({
      'reader.nightMode': '1',
      'studio.lastAgeBand': '8-10',
    })
  })

  it('delete 移除键；删除不存在的键不报错', async () => {
    const store = createSettingsStore(db)

    await store.set('reader.pinyinVisible', '0')
    await store.delete('reader.pinyinVisible')
    await store.delete('reader.pinyinVisible')

    expect(await store.get('reader.pinyinVisible')).toBeNull()
    expect(await store.all()).toEqual({})
  })
})
