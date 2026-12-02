import { readFile } from 'node:fs/promises'
import { getDocument } from 'pdfjs-dist/legacy/build/pdf.mjs'

/**
 * E2E 的 PDF 读取工具（31 号票）：用已有 devDependency `pdfjs-dist` 提取
 * 页尺寸与文本，供打印路径断言。
 *
 * 文本抽取注意（沿用 12 号打印探针）：子集字体的 ToUnicode 会把部分汉字映射为
 * 康熙部首（U+2F00–U+2FDF）或 U+2EDA「⻚」；先 NFKC，再把 U+2EDA 显式映射为「页」。
 */

export interface PdfTextItem {
  str: string
  x: number
  y: number
  fontSize: number
}

export interface PdfPageText {
  pageNumber: number
  width: number
  height: number
  items: PdfTextItem[]
}

export interface PdfAnalysis {
  pageCount: number
  widthPt: number
  heightPt: number
  pages: PdfPageText[]
}

const MM_TO_PT = 72 / 25.4

/** A4 的 pt 尺寸（595.28×841.89）；断言容差 ±1pt。 */
export const A4_WIDTH_PT = 595.28
export const A4_HEIGHT_PT = 841.89
export const PAGE_MARGIN_TOP_BOTTOM_PT = 18 * MM_TO_PT

/** 纯拼音文本块：允许带声调字符与空格分隔的多音节。 */
const PINYIN_RE =
  /^[a-zA-Zāáǎàēéěèīíǐìōóǒòūúǔùǖǘǚǜüńňǹḿ]+(?:\s+[a-zA-Zāáǎàēéěèīíǐìōóǒòūúǔùǖǘǚǜüńňǹḿ]+)*$/

export function normalizePdfText(text: string): string {
  return text.normalize('NFKC').replaceAll('\u2eda', '页')
}

export function compactPdfText(text: string): string {
  return normalizePdfText(text).replace(/\s+/g, '')
}

export async function analyzePdf(filePath: string): Promise<PdfAnalysis> {
  const data = new Uint8Array(await readFile(filePath))
  const document = await getDocument({ data, useSystemFonts: false }).promise
  const pages: PdfPageText[] = []
  let widthPt = 0
  let heightPt = 0

  for (let pageNumber = 1; pageNumber <= document.numPages; pageNumber += 1) {
    const page = await document.getPage(pageNumber)
    const viewport = page.getViewport({ scale: 1 })
    if (pageNumber === 1) {
      widthPt = viewport.width
      heightPt = viewport.height
    }
    const textContent = await page.getTextContent()
    const items: PdfTextItem[] = []
    for (const raw of textContent.items as Array<{
      str?: unknown
      transform?: number[]
      height?: number
    }>) {
      if (typeof raw.str !== 'string' || raw.str.length === 0) {
        continue
      }
      const transform = raw.transform ?? [1, 0, 0, 1, 0, 0]
      items.push({
        str: raw.str,
        x: transform[4] ?? 0,
        y: transform[5] ?? 0,
        fontSize: Math.hypot(transform[2] ?? 0, transform[3] ?? 0) || (raw.height ?? 0),
      })
    }
    pages.push({ pageNumber, width: viewport.width, height: viewport.height, items })
  }

  return { pageCount: document.numPages, widthPt, heightPt, pages }
}

export function pageText(page: PdfPageText): string {
  return page.items.map((item) => item.str).join('')
}

export function allText(analysis: PdfAnalysis): string {
  return analysis.pages.map((page) => pageText(page)).join('\n')
}

export function compactAllText(analysis: PdfAnalysis): string {
  return compactPdfText(allText(analysis))
}

/** 页眉（top）/页脚（bottom）边距带内的文本，按 x 从左到右拼接。 */
export function marginBandText(
  page: PdfPageText,
  band: 'top' | 'bottom',
  marginPt = PAGE_MARGIN_TOP_BOTTOM_PT,
): string {
  const items = page.items
    .filter((item) => (band === 'top' ? item.y > page.height - marginPt : item.y < marginPt))
    .sort((left, right) => left.x - right.x)
  return compactPdfText(items.map((item) => item.str).join(''))
}

/** 纯拼音文本块（用于「拼音开/关」断言）。 */
export function pinyinHits(analysis: PdfAnalysis): string[] {
  const hits: string[] = []
  for (const page of analysis.pages) {
    for (const item of page.items) {
      const trimmed = item.str.trim()
      if (trimmed.length > 0 && PINYIN_RE.test(trimmed)) {
        hits.push(trimmed)
      }
    }
  }
  return hits
}
