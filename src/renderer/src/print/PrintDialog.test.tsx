import { renderToStaticMarkup } from 'react-dom/server'
import { describe, expect, it } from 'vitest'
import type { PrintDocument } from '@core/contracts'
import { PrintDialog, PrintDialogView } from './PrintDialog'

function makeDocument(includePinyin: boolean): PrintDocument {
  return {
    title: '屋顶上的灯笼',
    meta: {
      ageBand: '6-7',
      tags: ['勇气'],
      wordCount: 381,
      createdAt: '2026-12-02T04:00:00.000Z',
    },
    includePinyin,
    blocks: [{ kind: 'paragraph', paragraphIndex: 0, text: '雪停了。' }],
  }
}

const noop = (): void => {}

describe('PrintDialogView', () => {
  it('只有「保留拼音」开关 + 系统打印 / 导出 PDF 两个动作', () => {
    const markup = renderToStaticMarkup(
      <PrintDialogView
        includePinyin
        busy={false}
        onTogglePinyin={noop}
        onSystemPrint={noop}
        onExportPdf={noop}
        onClose={noop}
      />,
    )

    expect(markup.match(/<input/g)).toHaveLength(1)
    expect(markup).toContain('type="checkbox"')
    expect(markup).toContain('保留拼音')
    expect(markup).toContain('系统打印')
    expect(markup).toContain('导出 PDF')
    // 一个关闭（取消）按钮 + 两个打印动作；没有页码范围/份数/双面等额外动作。
    expect(markup.match(/<button/g)).toHaveLength(3)
    expect(markup).not.toContain('预览')
    expect(markup).not.toContain('份数')
  })

  it('进行中禁用两个动作与开关，防止重复触发', () => {
    const markup = renderToStaticMarkup(
      <PrintDialogView
        includePinyin
        busy
        onTogglePinyin={noop}
        onSystemPrint={noop}
        onExportPdf={noop}
        onClose={noop}
      />,
    )

    expect(markup.match(/disabled=""/g)).toHaveLength(4)
  })
})

describe('PrintDialog', () => {
  it('「保留拼音」默认跟随 reader.pinyinVisible', () => {
    const onMarkup = renderToStaticMarkup(
      <PrintDialog document={makeDocument(true)} readerPinyinVisible onClose={noop} />,
    )
    const offMarkup = renderToStaticMarkup(
      <PrintDialog document={makeDocument(true)} readerPinyinVisible={false} onClose={noop} />,
    )

    expect(onMarkup).toContain('data-include-pinyin="true"')
    expect(offMarkup).toContain('data-include-pinyin="false"')
  })
})
