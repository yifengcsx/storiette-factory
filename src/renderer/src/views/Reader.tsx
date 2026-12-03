import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import type {
  PrintDocument,
  ReaderFontSize,
  ReaderSettingsView,
  SettingsPatch,
  StoryDetail,
} from '@core/contracts'
import { createPinyinAnnotator } from '@core/pinyin/annotator'
import type { PinyinWord } from '@core/pinyin/types'
import { IpcCallError, call } from '../lib/ipc'
import { PrintDialog } from '../print/PrintDialog'
import type { PrintOutcome } from '../print/print-flow'
import {
  buildReaderBlocks,
  readerFontSizePx,
  readerLoadErrorText,
  readerMetaText,
  selectFontSize,
  toggleNight,
  togglePinyin,
  type ReaderErrorText,
} from './reader-state'
import './reader.css'

/**
 * 阅读器（spec §7.4、07 排版终稿、票 29）。
 *
 * 全屏滚动 + 吸顶工具栏；偏好（字号/夜间/拼音）切换即乐观写库，失败回滚
 * 并给非阻塞提示；拼音逐段用 core 注音器重算，不落库、不过 IPC。打印复用
 * 24 号票的 `PrintDialog`，默认「保留拼音」取当前开关，不重新读库。
 */
export interface ReaderProps {
  storyId: string
  onBack(): void
}

const SIZE_LABELS: Record<ReaderFontSize, string> = { s: '小', m: '中', l: '大' }
const SIZE_ORDER: readonly ReaderFontSize[] = ['s', 'm', 'l']

const NOTICE_PINYIN = '拼音开关没有保存成功，已恢复原状。'
const NOTICE_NIGHT = '夜间模式没有保存成功，已恢复原状。'
const NOTICE_FONT = '字号没有保存成功，已恢复原状。'
const NOTICE_PRINT_PREPARE = '打印稿准备失败，请稍后重试。'
const NOTICE_PRINT_FAILED = '打印没有完成，请稍后重试。'

/**
 * 词典词条最长 4 字（core/custom-pinyin）；更长的 PinyinWord 是注音器的
 * 残余长串，不应当作不可拆分的词组，否则整块会被挤到下一行留下大段空白。
 */
const WORD_KEEP_TOGETHER_MAX = 4

function ParagraphContent({ words }: { words: PinyinWord[] }): React.JSX.Element {
  return (
    <>
      {words.map((word, wordIndex) => (
        <span
          className={
            Array.from(word.text).length > WORD_KEEP_TOGETHER_MAX ? 'word word--long' : 'word'
          }
          key={wordIndex}
        >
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

export function Reader({ storyId, onBack }: ReaderProps) {
  const [detail, setDetail] = useState<StoryDetail | null>(null)
  const [settings, setSettings] = useState<ReaderSettingsView | null>(null)
  const [error, setError] = useState<ReaderErrorText | null>(null)
  const [notice, setNotice] = useState<string | null>(null)
  const [printDocument, setPrintDocument] = useState<PrintDocument | null>(null)
  const [printBusy, setPrintBusy] = useState(false)
  const requestSeq = useRef(0)

  useEffect(() => {
    let cancelled = false
    // 滚动位置不持久化（spec §7.4）：每次进入都从题头开始。
    window.scrollTo(0, 0)
    setDetail(null)
    setSettings(null)
    setError(null)
    setPrintDocument(null)

    Promise.all([
      call(() => window.storiette.getSettings()),
      call(() => window.storiette.loadStory({ storyId })),
    ])
      .then(([view, story]) => {
        if (cancelled) {
          return
        }
        setDetail(story)
        setSettings(view.reader)
      })
      .catch((caught: unknown) => {
        if (cancelled) {
          return
        }
        setError(readerLoadErrorText(caught instanceof IpcCallError ? caught.code : null))
      })

    return () => {
      cancelled = true
    }
  }, [storyId])

  useEffect(() => {
    if (notice === null) {
      return
    }
    const timer = window.setTimeout(() => setNotice(null), 4000)
    return () => window.clearTimeout(timer)
  }, [notice])

  const annotator = useMemo(() => createPinyinAnnotator(), [])
  const blocks = useMemo(
    () => (detail === null ? [] : buildReaderBlocks(detail.paragraphs, detail.images)),
    [detail],
  )
  const paragraphWords = useMemo(() => {
    const map = new Map<number, PinyinWord[]>()
    for (const block of blocks) {
      if (block.kind === 'paragraph') {
        map.set(block.paragraphIndex, annotator.annotate(block.text))
      }
    }
    return map
  }, [blocks, annotator])

  /**
   * 乐观写库：先用 next 更新 UI，成功以服务端返回为准，失败回滚 previous。
   * 连续切换时只有最后一次请求可以落定，避免旧响应覆盖新状态。
   */
  const persistReader = useCallback(
    (
      previous: ReaderSettingsView,
      next: ReaderSettingsView,
      patch: SettingsPatch,
      failure: string,
    ) => {
      const seq = requestSeq.current + 1
      requestSeq.current = seq
      setSettings(next)
      call(() => window.storiette.updateSettings(patch))
        .then((view) => {
          if (requestSeq.current === seq) {
            setSettings(view.reader)
          }
        })
        .catch(() => {
          if (requestSeq.current !== seq) {
            return
          }
          setSettings(previous)
          setNotice(failure)
        })
    },
    [],
  )

  const choosePinyin = useCallback(() => {
    if (settings === null) {
      return
    }
    const { next, patch } = togglePinyin(settings.pinyinVisible)
    persistReader(settings, { ...settings, pinyinVisible: next }, patch, NOTICE_PINYIN)
  }, [settings, persistReader])

  const chooseNight = useCallback(() => {
    if (settings === null) {
      return
    }
    const { next, patch } = toggleNight(settings.nightMode)
    persistReader(settings, { ...settings, nightMode: next }, patch, NOTICE_NIGHT)
  }, [settings, persistReader])

  const chooseSize = useCallback(
    (size: ReaderFontSize) => {
      if (settings === null || settings.fontSize === size) {
        return
      }
      persistReader(settings, { ...settings, fontSize: size }, selectFontSize(size), NOTICE_FONT)
    },
    [settings, persistReader],
  )

  const openPrint = useCallback(() => {
    if (detail === null || settings === null || printBusy) {
      return
    }
    setPrintBusy(true)
    call(() =>
      window.storiette.buildPrintDocument({ storyId, includePinyin: settings.pinyinVisible }),
    )
      .then((document) => setPrintDocument(document))
      .catch(() => setNotice(NOTICE_PRINT_PREPARE))
      .finally(() => setPrintBusy(false))
  }, [detail, settings, printBusy, storyId])

  const closePrint = useCallback((outcome?: PrintOutcome) => {
    setPrintDocument(null)
    if (outcome?.status === 'failed') {
      setNotice(NOTICE_PRINT_FAILED)
    }
  }, [])

  const fontPx = settings === null ? null : readerFontSizePx(settings.fontSize)
  const rootStyle =
    fontPx === null ? undefined : ({ '--reader-font-size': `${fontPx}px` } as React.CSSProperties)
  const rootClass = [
    'reader',
    settings?.nightMode === true ? 'reader--night' : '',
    settings?.pinyinVisible === false ? 'reader--pinyin-off' : '',
  ]
    .filter((name) => name.length > 0)
    .join(' ')

  return (
    <div
      className={rootClass}
      style={rootStyle}
      data-testid="reader-view"
      data-font-size={settings?.fontSize ?? 'm'}
    >
      <header className="reader-toolbar">
        <div className="reader-toolbar-group">
          <button
            type="button"
            className="reader-tool"
            data-testid="reader-back"
            aria-label="返回书架"
            onClick={onBack}
          >
            ← 书架
          </button>
          <span className="reader-toolbar-title">{detail?.title ?? '阅读器'}</span>
        </div>
        <div className="reader-toolbar-group">
          <button
            type="button"
            className="reader-tool"
            data-testid="reader-pinyin"
            aria-label="拼音"
            aria-pressed={settings?.pinyinVisible ?? false}
            disabled={settings === null}
            onClick={choosePinyin}
          >
            拼音
          </button>
          <span className="reader-size-group" role="group" aria-label="字号">
            {SIZE_ORDER.map((size) => (
              <button
                key={size}
                type="button"
                className="reader-tool"
                data-testid={`reader-size-${size}`}
                aria-label={`字号${SIZE_LABELS[size]}`}
                aria-pressed={settings?.fontSize === size}
                disabled={settings === null}
                onClick={() => chooseSize(size)}
              >
                {SIZE_LABELS[size]}
              </button>
            ))}
          </span>
          <button
            type="button"
            className="reader-tool"
            data-testid="reader-night"
            aria-label="夜间模式"
            aria-pressed={settings?.nightMode ?? false}
            disabled={settings === null}
            onClick={chooseNight}
          >
            夜间
          </button>
          <button
            type="button"
            className="reader-tool"
            data-testid="reader-print"
            aria-label="打印"
            disabled={detail === null || settings === null || printBusy}
            onClick={openPrint}
          >
            打印
          </button>
        </div>
      </header>

      {error !== null ? (
        <main className="reader-error" role="alert" data-testid="reader-error">
          <h1>{error.title}</h1>
          <p>{error.detail}</p>
          <button
            type="button"
            className="reader-primary"
            data-testid="reader-error-back"
            onClick={onBack}
          >
            返回书架
          </button>
        </main>
      ) : detail === null || settings === null ? (
        <p className="reader-loading" role="status" data-testid="reader-loading">
          正在打开故事…
        </p>
      ) : (
        <main className="reader-page">
          <header className="reader-head">
            <h1 className="reader-title">{detail.title}</h1>
            <p className="reader-meta">{readerMetaText(detail)}</p>
          </header>
          <article className="reader-story" lang="zh-CN">
            {blocks.map((block) =>
              block.kind === 'paragraph' ? (
                <p className="reader-paragraph" key={`paragraph-${block.paragraphIndex}`}>
                  <ParagraphContent words={paragraphWords.get(block.paragraphIndex) ?? []} />
                </p>
              ) : (
                <figure className="reader-figure" key={`illustration-${block.sceneIndex}`}>
                  <img src={block.url} alt="" loading="lazy" />
                </figure>
              ),
            )}
          </article>
        </main>
      )}

      {notice !== null ? (
        <p className="reader-notice" role="status" data-testid="reader-notice">
          {notice}
        </p>
      ) : null}

      {printDocument !== null && settings !== null ? (
        <PrintDialog
          document={printDocument}
          readerPinyinVisible={settings.pinyinVisible}
          onClose={closePrint}
        />
      ) : null}
    </div>
  )
}
