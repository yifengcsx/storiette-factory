#!/usr/bin/env node
// 打印能力探针的 PDF 断言。
// 仅依赖 pdfjs-dist（devDependency），不 import src/，不触碰故事库。
// 用法：node scripts/print-probe/assert-pdf.mjs
// 成功退出码 0，任一断言失败退出码 1；结果写入 tmp/print-probe/results.json。

import { mkdir, readFile, writeFile } from 'node:fs/promises'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { getDocument, OPS } from 'pdfjs-dist/legacy/build/pdf.mjs'

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..')
const TMP_DIR = path.join(ROOT, 'tmp/print-probe')
const PDF_PATH = path.join(TMP_DIR, 'probe.pdf')

const A4_WIDTH_PT = 595.28
const A4_HEIGHT_PT = 841.89
const SIZE_TOLERANCE_PT = 1
const MM_TO_PT = 72 / 25.4
const MARGIN_TOP_BOTTOM_PT = 18 * MM_TO_PT
const MARGIN_LEFT_RIGHT_PT = 20 * MM_TO_PT
const FIGURE_WIDTH_PT = 120 * MM_TO_PT
const FIGURE_HEIGHT_PT = 90 * MM_TO_PT
const FIGURE_TOLERANCE_PT = 2
const HEADER_TITLE = '《屋顶上的灯笼》'
const HEADER_BRAND = '小故事工坊'
const BODY_FONT_PT = 12
const RT_FONT_PT = 6.6
const LINE_HEIGHT_PT = 22.8
const PINYIN_MIN_CLEARANCE_PT = 3
const PINYIN_OVERLAP_TOLERANCE_PT = 0.2

const results = []

function record(name, expectation, detail, passed, evidence) {
  results.push({ name, expectation, detail, passed, evidence })
  const mark = passed ? 'PASS' : 'FAIL'
  console.log(`[${mark}] ${name}`)
  console.log(`       期望：${expectation}`)
  console.log(`       实测：${detail}`)
  if (evidence) console.log(`       证据：${evidence}`)
}

async function loadPdf() {
  const data = new Uint8Array(await readFile(PDF_PATH))
  const doc = await getDocument({ data, useSystemFonts: false }).promise
  return doc
}

// 楷体/苹方子集字体的 ToUnicode 会把部分汉字映射为康熙部首（U+2F00–U+2FDF）
// 或 CJK 部首补充（U+2EDA「⻚」）。NFKC 可还原康熙部首，U+2EDA 需显式映射。
// 这是文本抽取层的归一化，不影响版面与视觉；报告会写明证据类型。
function normalizePdfText(text) {
  return text.normalize('NFKC').replaceAll('\u2eda', '页')
}

// 抽取一页的文本块（含坐标），供页眉/页脚带判定使用。
async function getTextItems(page) {
  const textContent = await page.getTextContent()
  return textContent.items
    .filter((item) => typeof item.str === 'string' && item.str.length > 0)
    .map((item) => ({
      str: item.str,
      x: item.transform[4],
      y: item.transform[5],
      width: item.width,
      height: item.height,
      fontSize: Math.hypot(item.transform[2], item.transform[3]) || item.height,
    }))
}

// 仅保留落在页面上下页边距带内的文本块，并按阅读顺序（x 升序）拼接。
function bandText(items, pageHeight, band) {
  const inBand = items.filter((item) =>
    band === 'top' ? item.y > pageHeight - MARGIN_TOP_BOTTOM_PT : item.y < MARGIN_TOP_BOTTOM_PT,
  )
  inBand.sort((a, b) => a.x - b.x)
  return { items: inBand, joined: inBand.map((item) => item.str).join('') }
}

// 追踪 PDF 图形状态矩阵，得到每个位图的实际落点（pt，原点在页面左下）。
async function getImagePlacements(page) {
  const operatorList = await page.getOperatorList()
  const placements = []
  const stack = []
  let matrix = [1, 0, 0, 1, 0, 0]
  const multiply = (m, n) => [
    m[0] * n[0] + m[2] * n[1],
    m[1] * n[0] + m[3] * n[1],
    m[0] * n[2] + m[2] * n[3],
    m[1] * n[2] + m[3] * n[3],
    m[0] * n[4] + m[2] * n[5] + m[4],
    m[1] * n[4] + m[3] * n[5] + m[5],
  ]
  for (let i = 0; i < operatorList.fnArray.length; i += 1) {
    const fn = operatorList.fnArray[i]
    const args = operatorList.argsArray[i]
    if (fn === OPS.save) {
      stack.push(matrix.slice())
    } else if (fn === OPS.restore) {
      matrix = stack.pop() ?? matrix
    } else if (fn === OPS.transform) {
      matrix = multiply(matrix, args)
    } else if (fn === OPS.paintImageXObject) {
      placements.push({
        x: matrix[4],
        y: matrix[5],
        width: Math.hypot(matrix[0], matrix[1]),
        height: Math.hypot(matrix[2], matrix[3]),
      })
    }
  }
  return placements
}

async function main() {
  await mkdir(TMP_DIR, { recursive: true })

  const doc = await loadPdf()
  const pageCount = doc.numPages
  record(
    'pdf-loads',
    'PDF 可被 pdfjs-dist 解析且至少 1 页',
    `页数 ${pageCount}`,
    pageCount >= 1,
    PDF_PATH,
  )

  const pages = []
  for (let i = 1; i <= pageCount; i += 1) {
    const page = await doc.getPage(i)
    pages.push(page)
  }

  const pageSize = pages[0].getViewport({ scale: 1 })
  record(
    'page-size-a4',
    `第 1 页尺寸 ${A4_WIDTH_PT}×${A4_HEIGHT_PT}pt（±${SIZE_TOLERANCE_PT}）`,
    `${pageSize.width.toFixed(2)}×${pageSize.height.toFixed(2)}pt`,
    Math.abs(pageSize.width - A4_WIDTH_PT) <= SIZE_TOLERANCE_PT &&
      Math.abs(pageSize.height - A4_HEIGHT_PT) <= SIZE_TOLERANCE_PT,
    'pdfjs page.getViewport({scale:1})',
  )

  record(
    'page-count-at-least-2',
    '页数 ≥ 2（正文产生自然分页）',
    `页数 ${pageCount}`,
    pageCount >= 2,
    'pdfjs document.numPages',
  )

  const pageTexts = []
  for (let i = 0; i < pages.length; i += 1) {
    pageTexts.push(await getTextItems(pages[i]))
  }

  const firstTop = bandText(pageTexts[0], pageSize.height, 'top')
  record(
    'first-page-header-hidden',
    '第 1 页顶部页边距带内无任何文本（@page :first 隐藏页眉）',
    firstTop.joined === ''
      ? '顶部页边距带为空'
      : `顶部页边距带文本：${JSON.stringify(firstTop.joined)}`,
    firstTop.joined === '',
    'pdfjs 文本块坐标（transform[5] > 页高 - 18mm）',
  )

  if (pageCount >= 2) {
    const secondTop = bandText(pageTexts[1], pageSize.height, 'top')
    const compact = normalizePdfText(secondTop.joined).replace(/\s+/g, '')
    const halfWidth = pageSize.width / 2
    const leftText = normalizePdfText(
      secondTop.items
        .filter((item) => item.x < halfWidth)
        .map((item) => item.str)
        .join(''),
    ).replace(/\s+/g, '')
    const rightText = normalizePdfText(
      secondTop.items
        .filter((item) => item.x >= halfWidth)
        .map((item) => item.str)
        .join(''),
    ).replace(/\s+/g, '')
    record(
      'second-page-header-visible',
      `第 2 页页眉含「${HEADER_TITLE}」与「${HEADER_BRAND}」，左标题右品牌`,
      `${compact}（左半：${leftText || '空'}；右半：${rightText || '空'}）`,
      compact.includes(HEADER_TITLE) &&
        compact.includes(HEADER_BRAND) &&
        leftText.includes(HEADER_TITLE) &&
        rightText.includes(HEADER_BRAND),
      'pdfjs 文本块坐标 + 页眉带按页宽中线分左右拼接',
    )
  }

  const footerProblems = []
  for (let i = 0; i < pageTexts.length; i += 1) {
    const bottom = bandText(pageTexts[i], pageSize.height, 'bottom')
    const compact = normalizePdfText(bottom.joined).replace(/\s+/g, '')
    const match = /第(\d+)页\/共(\d+)页/.exec(compact)
    if (!match) {
      footerProblems.push(`第 ${i + 1} 页页脚缺失：${JSON.stringify(compact)}`)
      continue
    }
    if (Number(match[1]) !== i + 1) {
      footerProblems.push(`第 ${i + 1} 页页码为 ${match[1]}`)
    }
    if (Number(match[2]) !== pageCount) {
      footerProblems.push(`第 ${i + 1} 页总页数为 ${match[2]}，实际 ${pageCount}`)
    }
  }
  record(
    'footer-counter-every-page',
    `每页底部含「第 N 页 / 共 M 页」，N 为页码，M = 实际页数 ${pageCount}（含首页）`,
    footerProblems.length === 0
      ? Array.from({ length: pageCount }, (_, i) => `第 ${i + 1} 页 / 共 ${pageCount} 页`).join(
          '；',
        )
      : footerProblems.join('；'),
    footerProblems.length === 0,
    'pdfjs 文本块坐标（transform[5] < 18mm）+ compact 正则',
  )

  const placements = []
  for (let i = 0; i < pages.length; i += 1) {
    const pagePlacements = await getImagePlacements(pages[i])
    for (const placement of pagePlacements) {
      placements.push({ ...placement, page: i + 1 })
    }
  }

  const marks = []
  for (let i = 0; i < pageTexts.length; i += 1) {
    for (const item of pageTexts[i]) {
      const text = normalizePdfText(item.str)
      if (text.includes('FIGMARK-TOP') || text.includes('FIGMARK-BOTTOM')) {
        marks.push({ page: i + 1, text, x: item.x, y: item.y })
      }
    }
  }

  const image = placements[0]
  const topMark = marks.find((mark) => mark.text.includes('FIGMARK-TOP'))
  const bottomMark = marks.find((mark) => mark.text.includes('FIGMARK-BOTTOM'))
  const figureProblems = []
  if (placements.length !== 1) {
    figureProblems.push(`位图出现 ${placements.length} 次（应为 1 次）`)
  }
  if (image) {
    if (Math.abs(image.width - FIGURE_WIDTH_PT) > FIGURE_TOLERANCE_PT) {
      figureProblems.push(`宽 ${image.width.toFixed(2)}pt（期望 ${FIGURE_WIDTH_PT.toFixed(2)}）`)
    }
    if (Math.abs(image.height - FIGURE_HEIGHT_PT) > FIGURE_TOLERANCE_PT) {
      figureProblems.push(`高 ${image.height.toFixed(2)}pt（期望 ${FIGURE_HEIGHT_PT.toFixed(2)}）`)
    }
    if (image.x < MARGIN_LEFT_RIGHT_PT - 1) {
      figureProblems.push(`左缘 ${image.x.toFixed(2)}pt 侵入左边距`)
    }
    if (image.x + image.width > pageSize.width - MARGIN_LEFT_RIGHT_PT + 1) {
      figureProblems.push(`右缘越过右边距`)
    }
    if (image.y < MARGIN_TOP_BOTTOM_PT - 1) {
      figureProblems.push(`下缘 ${image.y.toFixed(2)}pt 侵入下边距`)
    }
    if (image.y + image.height > pageSize.height - MARGIN_TOP_BOTTOM_PT + 1) {
      figureProblems.push(`上缘越过上边距`)
    }
    if (!topMark || topMark.page !== image.page) {
      figureProblems.push('FIGMARK-TOP 不在位图所在页')
    } else if (topMark.y < image.y + image.height - 12) {
      figureProblems.push('FIGMARK-TOP 不在位图顶部')
    }
    if (!bottomMark || bottomMark.page !== image.page) {
      figureProblems.push('FIGMARK-BOTTOM 不在位图所在页')
    } else if (bottomMark.y > image.y + 12) {
      figureProblems.push('FIGMARK-BOTTOM 不在位图底部')
    }
  }
  record(
    'figure-block-intact',
    `满宽 120mm 4:3 插图（${FIGURE_WIDTH_PT.toFixed(1)}×${FIGURE_HEIGHT_PT.toFixed(1)}pt）完整落在单一页，不跨页、不裁切`,
    image
      ? `第 ${image.page} 页，x=${image.x.toFixed(2)}pt，y=${image.y.toFixed(2)}pt，${image.width.toFixed(2)}×${image.height.toFixed(2)}pt；标记页：TOP=${topMark?.page ?? '缺'}，BOTTOM=${bottomMark?.page ?? '缺'}`
      : '未找到位图',
    figureProblems.length === 0,
    'pdfjs 图形状态矩阵（OPS.transform/paintImageXObject）算位图落点 + 位图内的 FIGMARK 文本坐标',
  )

  // ---- 12pt 拼音：字号、行高、压行与横向重叠 ----
  const CJK_RE = /[\u3400-\u9fff\uf900-\ufaff]/
  const PINYIN_RE = /^[a-zA-Zāáǎàēéěèīíǐìōóǒòūúǔùǖǘǚǜüńňǹḿ]+$/

  const bodyItems = pageTexts[0].filter((item) => item.fontSize >= 11.5)
  // 拼音块按“纯拉丁字母 + 声调符号”识别，不依赖字号，避免字号篡改时检查空转。
  const pinyinItems = pageTexts[0].filter(
    (item) => PINYIN_RE.test(item.str.trim()) && item.str.trim().length > 0,
  )

  const bodySizes = bodyItems.map((item) => item.fontSize)
  const bodySizeMedian = bodySizes.sort((a, b) => a - b)[Math.floor(bodySizes.length / 2)]
  const pinyinSizes = pinyinItems.map((item) => item.fontSize)
  const pinyinSizeMedian = pinyinSizes.sort((a, b) => a - b)[Math.floor(pinyinSizes.length / 2)]

  // 汉字基线集合（向上为 y 增大）：用于把 rt 归到所属行，并找出上一行。
  const bodyBaselines = [...new Set(bodyItems.map((item) => Math.round(item.y * 10) / 10))]
    .filter((y) =>
      bodyItems.some(
        (item) => Math.round(item.y * 10) / 10 === y && CJK_RE.test(normalizePdfText(item.str)),
      ),
    )
    .sort((a, b) => a - b)

  const collisions = []
  const horizontalOverlaps = []
  const lines = new Map()
  let minClearance = Number.POSITIVE_INFINITY
  let minHorizontalGap = Number.POSITIVE_INFINITY
  for (const item of pinyinItems) {
    const ownIndex = bodyBaselines.findLastIndex((y) => y < item.y - 0.5)
    if (ownIndex < 0) continue
    const own = bodyBaselines[ownIndex]
    const previous = bodyBaselines[ownIndex + 1]
    if (previous !== undefined) {
      const clearance = previous - (item.y + item.height)
      minClearance = Math.min(minClearance, clearance)
      if (clearance < PINYIN_MIN_CLEARANCE_PT) {
        collisions.push(`「${item.str}」上缘距上一行基线 ${clearance.toFixed(2)}pt`)
      }
    }
    if (!lines.has(own)) lines.set(own, [])
    lines.get(own).push(item)
  }
  for (const lineItems of lines.values()) {
    lineItems.sort((a, b) => a.x - b.x)
    for (let i = 1; i < lineItems.length; i += 1) {
      const prev = lineItems[i - 1]
      const curr = lineItems[i]
      const overlap = prev.x + prev.width - curr.x
      minHorizontalGap = Math.min(minHorizontalGap, -overlap)
      if (overlap > PINYIN_OVERLAP_TOLERANCE_PT) {
        horizontalOverlaps.push(`「${prev.str}」与「${curr.str}」横向重叠 ${overlap.toFixed(2)}pt`)
      }
    }
  }

  const pinyinText = pinyinItems.map((item) => item.str).join(' ')
  record(
    'pinyin-present',
    '第 1 页存在 ruby 拼音文本（rt 6.6pt，55%），且样本 xuě/tíng/shēng 可抽取',
    `拼音块 ${pinyinItems.length} 个，字号中位数 ${pinyinSizeMedian?.toFixed(2) ?? '无'}pt；含 xuě=${pinyinText.includes('xuě')}，tíng=${pinyinText.includes('tíng')}，shēng=${pinyinText.includes('shēng')}`,
    pinyinItems.length >= 20 &&
      Math.abs(pinyinSizeMedian - RT_FONT_PT) <= 0.2 &&
      pinyinText.includes('xuě') &&
      pinyinText.includes('tíng') &&
      pinyinText.includes('shēng'),
    'pdfjs 文本块字号（transform 缩放）+ 文本抽取',
  )

  record(
    'pinyin-no-line-collision',
    `12pt/1.9 下拼音上缘不越过上一行基线（最小净空 ${PINYIN_MIN_CLEARANCE_PT}pt），同行拼音不横向重叠`,
    collisions.length === 0 && horizontalOverlaps.length === 0
      ? `检查 ${pinyinItems.length} 个拼音块，${lines.size} 行；最小行间净空 ${minClearance.toFixed(2)}pt，最小横向间隙 ${minHorizontalGap.toFixed(2)}pt；无压行、无横向重叠`
      : [...collisions, ...horizontalOverlaps].slice(0, 6).join('；'),
    collisions.length === 0 && horizontalOverlaps.length === 0 && lines.size >= 2,
    'pdfjs 文本块坐标（基线 y + height 上缘 + width 右缘）+ 按汉字基线分行',
  )

  // 行高：取相邻汉字基线差的最常见值（排除段落间距），应为 12pt × 1.9 = 22.8pt。
  const gaps = []
  for (let i = 1; i < bodyBaselines.length; i += 1) {
    gaps.push(Number((bodyBaselines[i] - bodyBaselines[i - 1]).toFixed(1)))
  }
  const gapCounts = new Map()
  for (const gap of gaps) gapCounts.set(gap, (gapCounts.get(gap) ?? 0) + 1)
  const modalGap = [...gapCounts.entries()].sort((a, b) => b[1] - a[1])[0]?.[0]

  record(
    'body-typography',
    `正文 ${BODY_FONT_PT}pt（±0.2），行高 ${LINE_HEIGHT_PT}pt（±0.5），带拼音行不低于行高`,
    `正文字号中位数 ${bodySizeMedian?.toFixed(2) ?? '无'}pt；相邻基线最常见间距 ${modalGap ?? '无'}pt；全部间距 ${[...new Set(gaps)].sort((a, b) => a - b).join('/')}pt`,
    Math.abs(bodySizeMedian - BODY_FONT_PT) <= 0.2 &&
      Math.abs(modalGap - LINE_HEIGHT_PT) <= 0.5 &&
      gaps.every((gap) => gap >= LINE_HEIGHT_PT - 0.5),
    'pdfjs 文本块字号 + 汉字基线间距统计',
  )

  const failed = results.filter((item) => !item.passed)
  await writeFile(
    path.join(TMP_DIR, 'results.json'),
    JSON.stringify({ generatedAt: new Date().toISOString(), results }, null, 2),
  )
  console.log(`\n${results.length - failed.length}/${results.length} 项通过`)
  if (failed.length > 0) {
    process.exitCode = 1
  }
}

main().catch((error) => {
  console.error(error)
  process.exitCode = 1
})
