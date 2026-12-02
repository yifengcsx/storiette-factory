import type { PrintBlock, PrintDocument } from '@core/contracts'
import { createPinyinAnnotator } from '@core/pinyin/annotator'
import type { PinyinWord } from '@core/pinyin/types'
import { buildPrintPageStyle } from './header'
import { formatPrintMeta } from './meta'

/**
 * A4 打印稿视图（spec §8.1）。`blocks` 已由 23 号票按段落/插图交错排好，
 * 这里只按顺序渲染，不重新排序。拼音逐段用 core 的纯函数注音器重算；
 * `includePinyin=false` 时仍渲染 ruby，由 `print.css` 的 `rt { display: none }`
 * 隐藏，不切换渲染分支。
 */

const annotator = createPinyinAnnotator()

function ParagraphContent({ text }: { text: string }): React.JSX.Element {
  const words: PinyinWord[] = annotator.annotate(text)

  return (
    <>
      {words.map((word, wordIndex) => (
        <span className="word" key={wordIndex}>
          {word.chars.map((char, charIndex) =>
            char.pinyin === null ? (
              char.char
            ) : (
              <ruby key={charIndex}>
                {char.char}
                <rt>{char.pinyin}</rt>
              </ruby>
            ),
          )}
        </span>
      ))}
    </>
  )
}

function BlockView({ block }: { block: PrintBlock }): React.JSX.Element {
  if (block.kind === 'illustration') {
    return (
      <figure className="print-figure">
        <img src={block.url} alt="" />
      </figure>
    )
  }

  return (
    <p>
      <ParagraphContent text={block.text} />
    </p>
  )
}

export interface PrintRootProps {
  document: PrintDocument
  /** 覆盖弹层「保留拼音」开关的本次取值；缺省回显 `document.includePinyin`。 */
  includePinyin?: boolean
}

export function PrintRoot({ document, includePinyin }: PrintRootProps): React.JSX.Element {
  const pinyinOn = includePinyin ?? document.includePinyin

  return (
    <div className={`print-doc ${pinyinOn ? 'pinyin-on' : 'pinyin-off'}`}>
      <style dangerouslySetInnerHTML={{ __html: buildPrintPageStyle(document.title) }} />
      <header className="print-head">
        <div className="print-brand">小故事工坊</div>
        <h1>{document.title}</h1>
        <p className="print-meta">{formatPrintMeta(document.meta)}</p>
      </header>
      <article className="print-story">
        {document.blocks.map((block) =>
          block.kind === 'illustration' ? (
            <BlockView block={block} key={`illustration-${block.sceneIndex}`} />
          ) : (
            <BlockView block={block} key={`paragraph-${block.paragraphIndex}`} />
          ),
        )}
      </article>
      <p className="print-end">— 完 —</p>
    </div>
  )
}
