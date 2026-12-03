import { describe, expect, it } from 'vitest'
import { isSafePathSegment, normalizeArchiveEntryName } from './path-safety'

describe('normalizeArchiveEntryName（zip-slip 防护）', () => {
  it('接受包内的普通相对路径', () => {
    expect(normalizeArchiveEntryName('manifest.json')).toBe('manifest.json')
    expect(normalizeArchiveEntryName('images/story-a/0.png')).toBe('images/story-a/0.png')
  })

  it('拒绝绝对路径', () => {
    expect(normalizeArchiveEntryName('/abs')).toBeNull()
    expect(normalizeArchiveEntryName('/etc/passwd')).toBeNull()
    expect(normalizeArchiveEntryName('C:/evil')).toBeNull()
    expect(normalizeArchiveEntryName('C:evil')).toBeNull()
  })

  it('拒绝 .. 越界', () => {
    expect(normalizeArchiveEntryName('..')).toBeNull()
    expect(normalizeArchiveEntryName('../evil')).toBeNull()
    expect(normalizeArchiveEntryName('images/../../evil')).toBeNull()
    expect(normalizeArchiveEntryName('images/..')).toBeNull()
  })

  it('拒绝反斜杠与反斜杠越界', () => {
    expect(normalizeArchiveEntryName('images\\..\\evil')).toBeNull()
    expect(normalizeArchiveEntryName('..\\evil')).toBeNull()
    expect(normalizeArchiveEntryName('images\\0.png')).toBeNull()
  })

  it('拒绝空名与空路径段', () => {
    expect(normalizeArchiveEntryName('')).toBeNull()
    expect(normalizeArchiveEntryName('images//0.png')).toBeNull()
    expect(normalizeArchiveEntryName('images/')).toBeNull()
  })

  it('拒绝控制字符', () => {
    expect(normalizeArchiveEntryName('images/\u00000.png')).toBeNull()
    expect(normalizeArchiveEntryName('a\u001fb')).toBeNull()
    expect(normalizeArchiveEntryName('a\u007fb')).toBeNull()
  })
})

describe('isSafePathSegment', () => {
  it('接受 [A-Za-z0-9._-] 组成的单段', () => {
    expect(isSafePathSegment('story-a')).toBe(true)
    expect(isSafePathSegment('0.png')).toBe(true)
    expect(isSafePathSegment('a.b_c-1')).toBe(true)
  })

  it('拒绝空、点段、分隔符与绝对路径', () => {
    expect(isSafePathSegment('')).toBe(false)
    expect(isSafePathSegment('.')).toBe(false)
    expect(isSafePathSegment('..')).toBe(false)
    expect(isSafePathSegment('a/b')).toBe(false)
    expect(isSafePathSegment('a\\b')).toBe(false)
    expect(isSafePathSegment('/abs')).toBe(false)
    expect(isSafePathSegment('C:evil')).toBe(false)
    expect(isSafePathSegment('a b')).toBe(false)
  })
})
