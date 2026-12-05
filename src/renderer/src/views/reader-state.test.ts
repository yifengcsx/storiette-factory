import { describe, expect, it } from 'vitest'
import type { StoryImage } from '@core/contracts'
import {
  DEFAULT_READER_FONT_SIZE,
  buildReaderBlocks,
  readerFontSizePx,
  readerLoadErrorText,
  readerMetaText,
  selectFontSize,
  toggleNight,
  togglePinyin,
} from './reader-state'

describe('readerFontSizePx', () => {
  it('三档字号按 07 规格映射为 21/24/28 px', () => {
    expect(readerFontSizePx('s')).toBe(21)
    expect(readerFontSizePx('m')).toBe(24)
    expect(readerFontSizePx('l')).toBe(28)
  })

  it('默认中档 24 px', () => {
    expect(DEFAULT_READER_FONT_SIZE).toBe('m')
    expect(readerFontSizePx(DEFAULT_READER_FONT_SIZE)).toBe(24)
  })
})

describe('buildReaderBlocks', () => {
  it('按 afterParagraph（1 起）把插图插到对应段落之后，不按首/中/尾硬编码', () => {
    const paragraphs = ['第一段', '第二段', '第三段', '第四段']
    const images: StoryImage[] = [
      { sceneIndex: 1, afterParagraph: 3, url: 'storiette-image://story-1/1.png' },
      { sceneIndex: 0, afterParagraph: 1, url: 'storiette-image://story-1/0.png' },
    ]

    expect(buildReaderBlocks(paragraphs, images)).toEqual([
      { kind: 'paragraph', paragraphIndex: 0, text: '第一段' },
      {
        kind: 'illustration',
        sceneIndex: 0,
        afterParagraph: 1,
        url: 'storiette-image://story-1/0.png',
      },
      { kind: 'paragraph', paragraphIndex: 1, text: '第二段' },
      { kind: 'paragraph', paragraphIndex: 2, text: '第三段' },
      {
        kind: 'illustration',
        sceneIndex: 1,
        afterParagraph: 3,
        url: 'storiette-image://story-1/1.png',
      },
      { kind: 'paragraph', paragraphIndex: 3, text: '第四段' },
    ])
  })

  it('锚定最后一段的插图保留在末段之后，不做特殊处理', () => {
    const blocks = buildReaderBlocks(
      ['第一段', '第二段'],
      [{ sceneIndex: 0, afterParagraph: 2, url: 'storiette-image://story-1/0.png' }],
    )

    expect(blocks.map((block) => block.kind)).toEqual(['paragraph', 'paragraph', 'illustration'])
  })

  it('没有插图时只按原顺序输出段落', () => {
    const blocks = buildReaderBlocks(['甲', '乙'], [])

    expect(blocks).toEqual([
      { kind: 'paragraph', paragraphIndex: 0, text: '甲' },
      { kind: 'paragraph', paragraphIndex: 1, text: '乙' },
    ])
  })
})
describe('togglePinyin', () => {
  it('开启时关闭，并生成 settings:update 的 reader.pinyinVisible 补丁', () => {
    expect(togglePinyin(true)).toEqual({
      next: false,
      patch: { reader: { pinyinVisible: false } },
    })
  })

  it('关闭时重新开启，打印默认值复用同一状态', () => {
    expect(togglePinyin(false)).toEqual({
      next: true,
      patch: { reader: { pinyinVisible: true } },
    })
  })
})

describe('toggleNight', () => {
  it('日间切夜间并即时写 reader.nightMode', () => {
    expect(toggleNight(false)).toEqual({ next: true, patch: { reader: { nightMode: true } } })
  })

  it('夜间切回日间', () => {
    expect(toggleNight(true)).toEqual({ next: false, patch: { reader: { nightMode: false } } })
  })
})

describe('selectFontSize', () => {
  it('字号三档各自生成 reader.fontSize 补丁', () => {
    expect(selectFontSize('s')).toEqual({ reader: { fontSize: 's' } })
    expect(selectFontSize('m')).toEqual({ reader: { fontSize: 'm' } })
    expect(selectFontSize('l')).toEqual({ reader: { fontSize: 'l' } })
  })
})

describe('readerMetaText', () => {
  it('元信息为「年龄带 · 主标签 · 辅标签 · 字数」，分隔符统一为 ·', () => {
    expect(
      readerMetaText({
        ageBand: '6-7',
        mainTag: '勇气',
        subTags: ['亲情', '成长'],
        wordCount: 381,
      }),
    ).toBe('6–7 岁 · 勇气 · 亲情 · 成长 · 约 381 字')
  })

  it('年龄带 8–10 与无辅标签时只保留主标签', () => {
    expect(
      readerMetaText({ ageBand: '8-10', mainTag: '好奇心', subTags: [], wordCount: 500 }),
    ).toBe('8–10 岁 · 好奇心 · 约 500 字')
  })

  it('新年龄带 8–9 与 10–12 分别显示对应标签', () => {
    expect(readerMetaText({ ageBand: '8-9', mainTag: '友谊', subTags: [], wordCount: 400 })).toBe(
      '8–9 岁 · 友谊 · 约 400 字',
    )
    expect(
      readerMetaText({ ageBand: '10-12', mainTag: '公平', subTags: ['成长'], wordCount: 700 }),
    ).toBe('10–12 岁 · 公平 · 成长 · 约 700 字')
  })
})

describe('readerLoadErrorText', () => {
  it('E_NOT_FOUND 提示故事不存在', () => {
    const text = readerLoadErrorText('E_NOT_FOUND')
    expect(text.title).toBe('故事不存在')
    expect(text.detail).toContain('书架')
  })

  it('其他错误给中文可重试提示，不回显错误码或堆栈', () => {
    const text = readerLoadErrorText('E_DB')
    expect(text.title).toContain('故事')
    expect(text.detail).toContain('重试')
    expect(`${text.title}${text.detail}`).not.toContain('E_DB')
  })

  it('未知异常同样显示中文提示', () => {
    const text = readerLoadErrorText(null)
    expect(text.title).toContain('故事')
    expect(text.detail.length).toBeGreaterThan(0)
  })
})
