import { describe, expect, it } from 'vitest'
import type { StoryDetail } from '../contracts/types'
import { buildPrintDocument } from './print-document'
import { makeStoryDetail } from './test-support'

describe('buildPrintDocument 纯投影（验收 15）', () => {
  it('段落与插图按 afterParagraph 交错，顺序稳定', () => {
    const detail = makeStoryDetail()

    const document = buildPrintDocument(detail, true)

    expect(document.title).toBe(detail.title)
    expect(document.blocks).toEqual([
      { kind: 'paragraph', paragraphIndex: 0, text: '第一段。' },
      {
        kind: 'illustration',
        sceneIndex: 0,
        afterParagraph: 1,
        url: 'storiette-image://story-1/0.png',
      },
      { kind: 'paragraph', paragraphIndex: 1, text: '第二段。' },
      {
        kind: 'illustration',
        sceneIndex: 1,
        afterParagraph: 2,
        url: 'storiette-image://story-1/1.png',
      },
      { kind: 'paragraph', paragraphIndex: 2, text: '第三段。' },
    ])
  })

  it('meta 含 createdAt、ageBand、tags（主标签在前）与 wordCount', () => {
    const detail = makeStoryDetail({
      mainTag: '友谊',
      subTags: ['分享', '同理心'],
      wordCount: 512,
      ageBand: '8-10',
      createdAt: '2026-12-02T11:00:00.000Z',
    })

    const document = buildPrintDocument(detail, false)

    expect(document.meta).toEqual({
      ageBand: '8-10',
      tags: ['友谊', '分享', '同理心'],
      wordCount: 512,
      createdAt: '2026-12-02T11:00:00.000Z',
    })
  })

  it('includePinyin 原样回显，不做注音', () => {
    const detail = makeStoryDetail()

    expect(buildPrintDocument(detail, true).includePinyin).toBe(true)
    expect(buildPrintDocument(detail, false).includePinyin).toBe(false)
  })

  it('没有插图时只输出段落', () => {
    const detail: StoryDetail = makeStoryDetail({ images: [] })

    const kinds = buildPrintDocument(detail, false).blocks.map((block) => block.kind)

    expect(kinds).toEqual(['paragraph', 'paragraph', 'paragraph'])
  })
})
