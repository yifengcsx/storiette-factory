import { describe, expect, it } from 'vitest'
import type { StorySummary } from '@core/contracts'
import {
  deleteErrorText,
  libraryErrorText,
  resolveLibraryEmptyState,
  toggleTagSelection,
  toStoryCard,
} from './library-state'

describe('toggleTagSelection', () => {
  it('未选中时点击标签即选中该标签', () => {
    expect(toggleTagSelection(null, '勇气')).toBe('勇气')
  })

  it('点击另一个标签时切换筛选目标', () => {
    expect(toggleTagSelection('好奇心', '勇气')).toBe('勇气')
  })

  it('再次点击已选中的标签取消筛选', () => {
    expect(toggleTagSelection('勇气', '勇气')).toBeNull()
  })
})

describe('resolveLibraryEmptyState', () => {
  it('无筛选且没有故事时是「故事库为空」', () => {
    expect(resolveLibraryEmptyState(0, null)).toBe('empty-library')
  })

  it('有筛选且没有匹配故事时是「筛选无结果」', () => {
    expect(resolveLibraryEmptyState(0, '勇气')).toBe('empty-filter')
  })

  it('有故事时不显示空状态', () => {
    expect(resolveLibraryEmptyState(3, null)).toBeNull()
    expect(resolveLibraryEmptyState(1, '勇气')).toBeNull()
  })
})

describe('libraryErrorText', () => {
  it('E_DB 显示「故事库读取失败」', () => {
    expect(libraryErrorText('E_DB').title).toBe('故事库读取失败')
  })

  it('其他错误也显示中文文案，且不回显错误码', () => {
    const text = libraryErrorText('E_INTERNAL')
    expect(text.title).toContain('故事库')
    expect(`${text.title}${text.detail}`).not.toContain('E_INTERNAL')
  })

  it('未知异常同样给出可重试的中文提示', () => {
    const text = libraryErrorText(null)
    expect(text.title).toContain('故事库')
    expect(text.detail).toContain('重试')
  })
})

describe('deleteErrorText', () => {
  it('E_DB 显示固定的删除失败文案，并说明故事仍在书架', () => {
    expect(deleteErrorText('E_DB')).toBe('删除失败：本地故事库暂时不可用，故事仍在书架上。')
  })

  it('其他错误用安全通用文案，不回显错误码', () => {
    for (const code of ['E_NOT_FOUND', 'E_INTERNAL', null] as const) {
      const text = deleteErrorText(code)
      expect(text).toContain('删除没有完成')
      expect(text).toContain('故事仍在书架上')
      expect(text).not.toContain('E_')
    }
  })
})

describe('toStoryCard', () => {
  it('元信息为「字数 字 · 本机时区 YYYY-MM-DD」', () => {
    const createdAt = new Date(2026, 11, 3, 12, 0, 0).toISOString()
    const summary: StorySummary = {
      id: 'story-1',
      title: '屋顶上的灯笼',
      mainTag: '勇气',
      subTags: ['亲情', '成长'],
      wordCount: 381,
      createdAt,
      coverUrl: 'storiette-image://story-1/0.png',
    }

    const card = toStoryCard(summary)

    expect(card.metaText).toBe('381 字 · 2026-12-03')
    expect(card.id).toBe('story-1')
    expect(card.coverUrl).toBe('storiette-image://story-1/0.png')
  })
})
