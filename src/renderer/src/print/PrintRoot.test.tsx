import { renderToStaticMarkup } from 'react-dom/server'
import { describe, expect, it } from 'vitest'
import type { PrintDocument } from '@core/contracts'
import { PrintRoot } from './PrintRoot'

const ILLUSTRATION_URL = 'storiette-image://story-1/0.png'

function makeDocument(overrides: Partial<PrintDocument> = {}): PrintDocument {
  return {
    title: '屋顶上的灯笼',
    meta: {
      ageBand: '6-7',
      tags: ['勇气', '怕与安全感'],
      wordCount: 381,
      createdAt: new Date(2026, 11, 2, 12, 0, 0).toISOString(),
    },
    includePinyin: true,
    blocks: [
      { kind: 'paragraph', paragraphIndex: 0, text: '雪停了。' },
      {
        kind: 'illustration',
        sceneIndex: 0,
        afterParagraph: 1,
        url: ILLUSTRATION_URL,
      },
      { kind: 'paragraph', paragraphIndex: 1, text: '第二段。' },
    ],
    ...overrides,
  }
}

describe('PrintRoot', () => {
  it('首页题头：品牌、完整标题、元信息与文末「— 完 —」', () => {
    const markup = renderToStaticMarkup(<PrintRoot document={makeDocument()} />)

    expect(markup).toContain('小故事工坊')
    expect(markup).toContain('<h1>屋顶上的灯笼</h1>')
    expect(markup).toContain('6–7 岁 · 勇气 / 怕与安全感 · 约 381 字 · 生成于 2026-12-02')
    expect(markup).toContain('— 完 —')
  })

  it('按 blocks 顺序渲染段落与插图，插图无图注', () => {
    const markup = renderToStaticMarkup(<PrintRoot document={makeDocument()} />)
    // 去掉 ruby 的 rt 与标签，得到读者看到的正文顺序。
    const text = markup.replaceAll(/<rt>.*?<\/rt>/g, '').replaceAll(/<[^>]*>/g, '')

    const firstParagraph = text.indexOf('雪停了。')
    const secondParagraph = text.indexOf('第二段。')
    const figure = markup.indexOf('<figure')

    expect(firstParagraph).toBeGreaterThan(-1)
    expect(secondParagraph).toBeGreaterThan(firstParagraph)
    expect(figure).toBeGreaterThan(-1)
    expect(markup).toContain(`<img src="${ILLUSTRATION_URL}" alt=""/>`)
    expect(markup).not.toContain('<figcaption')
  })

  it('页眉标题由字面量注入 @page，长标题在页眉截断而首页保留全文', () => {
    const longTitle = '一二三四五六七八九十一二三四五六七八九十多出来的一'
    const markup = renderToStaticMarkup(<PrintRoot document={makeDocument({ title: longTitle })} />)

    expect(markup).toContain(`<h1>${longTitle}</h1>`)
    expect(markup).toContain('content: "《一二三四五六七八九十一二三四五六七八九…》"')
    expect(markup).not.toContain(`content: "《${longTitle}》"`)
  })

  it('保留拼音：逐段重算 ruby，includePinyin=true 时根节点为 pinyin-on', () => {
    const markup = renderToStaticMarkup(
      <PrintRoot document={makeDocument({ includePinyin: true })} />,
    )

    expect(markup).toContain('class="print-doc pinyin-on"')
    expect(markup).toContain('<ruby>雪<rt>xuě</rt></ruby>')
  })

  it('关闭拼音不切换渲染分支：仍输出 ruby，仅根节点 pinyin-off 交给 CSS 隐藏', () => {
    const markup = renderToStaticMarkup(
      <PrintRoot document={makeDocument({ includePinyin: false })} />,
    )

    expect(markup).toContain('class="print-doc pinyin-off"')
    expect(markup).toContain('<ruby>雪<rt>xuě</rt></ruby>')
  })

  it('参数 includePinyin 覆盖文档回显值', () => {
    const markup = renderToStaticMarkup(
      <PrintRoot document={makeDocument({ includePinyin: true })} includePinyin={false} />,
    )

    expect(markup).toContain('class="print-doc pinyin-off"')
  })
})
