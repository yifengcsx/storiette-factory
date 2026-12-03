import { customPinyin, pinyin } from 'pinyin-pro'
import { CUSTOM_PINYIN, NON_ERHUA_ER_BEGINNINGS, NON_ERHUA_ER_ENDINGS } from './custom-pinyin'
import type { PinyinAnnotator, PinyinChar, PinyinWord } from './types'

/** spec §9：逐字、带调符号；`toneSandhi` 只开「一/不」，`thirdTone` 保持关闭。 */
const PINYIN_OPTIONS = { type: 'all', toneType: 'symbol', toneSandhi: true } as const

const HAN_PATTERN = /\p{Script=Han}/u

/** 中文标点：跳过注音，句末标点归属前一词块；英文标点走非汉字段。 */
const CJK_PUNCTUATION = new Set(Array.from('，。！？；：、（）《》〈〉「」『』【】〔〕“”‘’…—～·'))

/** 长词优先，保证「小朋友们」不会先命中「朋友们」。 */
const CUSTOM_TERMS = Object.keys(CUSTOM_PINYIN)
  .map((term) => ({ term, chars: Array.from(term) }))
  .sort((a, b) => b.chars.length - a.chars.length)

let customDictionaryRegistered = false

function isHan(char: string): boolean {
  return HAN_PATTERN.test(char)
}

function isCjkPunctuation(char: string): boolean {
  return CJK_PUNCTUATION.has(char)
}

function toPlainWord(codePoints: string[]): PinyinWord {
  return {
    text: codePoints.join(''),
    chars: codePoints.map((char) => ({ char, pinyin: null })),
  }
}

function appendPunctuation(word: PinyinWord, punctuation: string[]): void {
  word.text += punctuation.join('')
  for (const char of punctuation) {
    word.chars.push({ char, pinyin: null })
  }
}

function ensureCustomDictionary(): void {
  if (customDictionaryRegistered) {
    return
  }
  customPinyin(CUSTOM_PINYIN)
  customDictionaryRegistered = true
}

function toPinyinChars(run: string): PinyinChar[] {
  return pinyin(run, PINYIN_OPTIONS).map((row) => ({
    char: row.origin,
    pinyin: row.pinyin === '' ? null : row.pinyin,
  }))
}

/**
 * 儿化：`X儿` 作为词尾时把「儿」改写为 `r`（pinyin-pro 一律给 ér/er）。
 * 用两张非儿化词表排除「女儿、儿童、儿子」这类独立音节，避免误伤。
 */
function applyErhua(chars: PinyinChar[]): void {
  for (let index = 1; index < chars.length; index += 1) {
    if (chars[index].char !== '儿' || !isHan(chars[index - 1].char)) {
      continue
    }
    const previous = chars[index - 1].char
    const next = chars[index + 1]?.char
    if (NON_ERHUA_ER_ENDINGS.has(previous + '儿')) {
      continue
    }
    if (next !== undefined && NON_ERHUA_ER_BEGINNINGS.has('儿' + next)) {
      continue
    }
    chars[index].pinyin = 'r'
  }
}

/** 汉字段切词：命中的词典词条各成一块，其余连续字合成一块，字符不丢。 */
function splitHanRun(run: string): string[] {
  const chars = Array.from(run)
  const words: string[] = []
  let buffer: string[] = []
  let index = 0

  while (index < chars.length) {
    const matched = CUSTOM_TERMS.find(({ chars: termChars }) =>
      termChars.every((termChar, offset) => chars[index + offset] === termChar),
    )
    if (!matched) {
      buffer.push(chars[index])
      index += 1
      continue
    }
    if (buffer.length > 0) {
      words.push(buffer.join(''))
      buffer = []
    }
    words.push(matched.term)
    index += matched.chars.length
  }

  if (buffer.length > 0) {
    words.push(buffer.join(''))
  }
  return words
}

function annotateHanRun(run: string): PinyinWord[] {
  const chars = toPinyinChars(run)
  applyErhua(chars)
  const words: PinyinWord[] = []
  let cursor = 0

  for (const text of splitHanRun(run)) {
    const length = Array.from(text).length
    words.push({ text, chars: chars.slice(cursor, cursor + length) })
    cursor += length
  }
  return words
}

function annotateParagraph(paragraph: string): PinyinWord[] {
  if (paragraph === '') {
    return []
  }

  const codePoints = Array.from(paragraph)
  const words: PinyinWord[] = []
  let index = 0

  while (index < codePoints.length) {
    if (!isHan(codePoints[index])) {
      let end = index + 1
      while (end < codePoints.length && !isHan(codePoints[end])) {
        end += 1
      }
      words.push(toPlainWord(codePoints.slice(index, end)))
      index = end
      continue
    }

    let end = index + 1
    while (end < codePoints.length && isHan(codePoints[end])) {
      end += 1
    }

    const run = codePoints.slice(index, end).join('')
    const runWords = annotateHanRun(run)

    let punctuationEnd = end
    while (punctuationEnd < codePoints.length && isCjkPunctuation(codePoints[punctuationEnd])) {
      punctuationEnd += 1
    }
    appendPunctuation(runWords[runWords.length - 1], codePoints.slice(end, punctuationEnd))

    words.push(...runWords)
    index = punctuationEnd
  }

  return words
}

/**
 * 纯函数注音器：阅读器与打印视图共用的入口。
 * 不读写文件、不落库、不过 IPC；同一输入多次调用结果一致。
 */
export function createPinyinAnnotator(): PinyinAnnotator {
  ensureCustomDictionary()
  return { annotate: annotateParagraph }
}
