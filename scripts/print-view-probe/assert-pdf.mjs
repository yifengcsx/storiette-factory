#!/usr/bin/env node
// 打印稿视图探针 · 第三步：用 pdfjs-dist（devDependency）断言两份真实 PDF。
// 用法：node scripts/print-view-probe/assert-pdf.mjs
// 断言失败退出码 1，结果写入 tmp/print-view-probe/results.json。
//
// 文本抽取注意（沿用 12 号探针）：子集字体的 ToUnicode 会把部分汉字映射为
// 康熙部首（U+2F00–U+2FDF）或 U+2EDA「⻚」。先 NFKC，再把 U+2EDA 显式映射为「页」。

import { mkdir, readFile, writeFile } from 'node:fs/promises'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { getDocument, OPS } from 'pdfjs-dist/legacy/build/pdf.mjs'

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..')
const TMP_DIR = path.join(ROOT, 'tmp/print-view-probe')

const A4_WIDTH_PT = 595.28
const A4_HEIGHT_PT = 841.89
const SIZE_TOLERANCE_PT = 1
const MM_TO_PT = 72 / 25.4
const MARGIN_TOP_BOTTOM_PT = 18 * MM_TO_PT
const MARGIN_LEFT_RIGHT_PT = 20 * MM_TO_PT
const FIGURE_WIDTH_PT = 120 * MM_TO_PT
const FIGURE_HEIGHT_PT = 90 * MM_TO_PT
const FIGURE_TOLERANCE_PT = 2
const RT_FONT_PT = 6.6
const PROBE_IMAGE_COUNT = 2
const HEADER_TITLE = '《屋顶上的灯笼》'
const HEADER_BRAND = '小故事工坊'
const APP_UI_MARKER = 'APPUI-MARKER-SHOULD-NOT-PRINT'
const DIALOG_MARKER = 'PRINTDIALOG-MARKER-SHOULD-NOT-PRINT'
const PINYIN_SAMPLES = ['xuě', 'tíng', 'shēng']

// PDF 抽取会把连续行内拼音合并成「xuě tíng」这样的多音节文本块，因此允许空格分隔。
const PINYIN_RE =
  /^[a-zA-Zāáǎàēéěèīíǐìōóǒòūúǔùǖǘǚǜüńňǹḿ]+(?:\s+[a-zA-Zāáǎàēéěèīíǐìōóǒòūúǔùǖǘǚǜüńňǹḿ]+)*$/

const results = []

function record(variant, name, expectation, detail, passed, evidence) {
  results.push({ variant, name, expectation, detail, passed, evidence })
  console.log(`[${passed ? 'PASS' : 'FAIL'}] ${variant} · ${name}`)
  console.log(`       期望：${expectation}`)
  console.log(`       实测：${detail}`)
  if (evidence) console.log(`       证据：${evidence}`)
}

function normalizePdfText(text) {
  return text.normalize('NFKC').replaceAll('\u2eda', '页')
}

function compact(text) {
  return normalizePdfText(text).replace(/\s+/g, '')
}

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

function bandItems(items, pageHeight, band) {
  const inBand = items.filter((item) =>
    band === 'top' ? item.y > pageHeight - MARGIN_TOP_BOTTOM_PT : item.y < MARGIN_TOP_BOTTOM_PT,
  )
  inBand.sort((a, b) => a.x - b.x)
  return inBand
}

function isInMarginBand(item, pageHeight) {
  return item.y > pageHeight - MARGIN_TOP_BOTTOM_PT || item.y < MARGIN_TOP_BOTTOM_PT
}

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

async function assertVariant({ name, expectPinyin }) {
  const pdfPath = path.join(TMP_DIR, `${name}.pdf`)
  const data = new Uint8Array(await readFile(pdfPath))
  const doc = await getDocument({ data, useSystemFonts: false }).promise
  const pageCount = doc.numPages
  const pages = []
  for (let i = 1; i <= pageCount; i += 1) {
    pages.push(await doc.getPage(i))
  }
  const viewport = pages[0].getViewport({ scale: 1 })
  const pageTexts = []
  for (const page of pages) {
    pageTexts.push(await getTextItems(page))
  }
  const allCompact = compact(
    pageTexts
      .flat()
      .map((item) => item.str)
      .join(''),
  )

  record(
    name,
    'pdf-loads',
    'PDF 可被 pdfjs-dist 解析',
    `页数 ${pageCount}`,
    pageCount >= 1,
    pdfPath,
  )

  record(
    name,
    'page-size-a4',
    `A4 595.28×841.89pt（±${SIZE_TOLERANCE_PT}）`,
    `${viewport.width.toFixed(2)}×${viewport.height.toFixed(2)}pt`,
    Math.abs(viewport.width - A4_WIDTH_PT) <= SIZE_TOLERANCE_PT &&
      Math.abs(viewport.height - A4_HEIGHT_PT) <= SIZE_TOLERANCE_PT,
    'pdfjs page.getViewport({scale:1})',
  )

  record(
    name,
    'page-count-at-least-2',
    '页数 ≥ 2（正文自然分页）',
    `页数 ${pageCount}`,
    pageCount >= 2,
    'pdfjs document.numPages',
  )

  const firstTop = bandItems(pageTexts[0], viewport.height, 'top')
  record(
    name,
    'first-page-header-hidden',
    '第 1 页顶部页边距带内无文本（@page :first 隐藏页眉）',
    firstTop.length === 0 ? '顶部页边距带为空' : JSON.stringify(firstTop.map((i) => i.str)),
    firstTop.length === 0,
    'pdfjs 文本块坐标（transform[5] > 页高 - 18mm）',
  )

  if (pageCount >= 2) {
    const secondTop = bandItems(pageTexts[1], viewport.height, 'top')
    const halfWidth = viewport.width / 2
    const left = compact(
      secondTop
        .filter((i) => i.x < halfWidth)
        .map((i) => i.str)
        .join(''),
    )
    const right = compact(
      secondTop
        .filter((i) => i.x >= halfWidth)
        .map((i) => i.str)
        .join(''),
    )
    record(
      name,
      'second-page-header-visible',
      `第 2 页页眉左「${HEADER_TITLE}」右「${HEADER_BRAND}」`,
      `左半：${left || '空'}；右半：${right || '空'}`,
      left.includes(HEADER_TITLE) && right.includes(HEADER_BRAND),
      'pdfjs 文本块坐标 + 页宽中线分左右',
    )
  } else {
    record(name, 'second-page-header-visible', '第 2 页页眉', '页数不足 2', false, '')
  }

  const footerProblems = []
  for (let i = 0; i < pageTexts.length; i += 1) {
    const bottom = compact(
      bandItems(pageTexts[i], viewport.height, 'bottom')
        .map((x) => x.str)
        .join(''),
    )
    const match = /第(\d+)页\/共(\d+)页/.exec(bottom)
    if (!match) {
      footerProblems.push(`第 ${i + 1} 页页脚缺失：${JSON.stringify(bottom)}`)
      continue
    }
    if (Number(match[1]) !== i + 1) footerProblems.push(`第 ${i + 1} 页页码为 ${match[1]}`)
    if (Number(match[2]) !== pageCount) {
      footerProblems.push(`第 ${i + 1} 页总页数为 ${match[2]}，实际 ${pageCount}`)
    }
  }
  record(
    name,
    'footer-counter-every-page',
    `每页页脚「第 N 页 / 共 M 页」，M = 实际页数 ${pageCount}（含首页）`,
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
    for (const placement of await getImagePlacements(pages[i])) {
      placements.push({ ...placement, page: i + 1 })
    }
  }
  const figureProblems = []
  if (placements.length !== PROBE_IMAGE_COUNT) {
    figureProblems.push(`位图出现 ${placements.length} 次（应为 ${PROBE_IMAGE_COUNT} 次）`)
  }
  for (const image of placements) {
    if (Math.abs(image.width - FIGURE_WIDTH_PT) > FIGURE_TOLERANCE_PT) {
      figureProblems.push(`宽 ${image.width.toFixed(2)}pt（期望 ${FIGURE_WIDTH_PT.toFixed(2)}）`)
    }
    if (Math.abs(image.height - FIGURE_HEIGHT_PT) > FIGURE_TOLERANCE_PT) {
      figureProblems.push(`高 ${image.height.toFixed(2)}pt（期望 ${FIGURE_HEIGHT_PT.toFixed(2)}）`)
    }
    if (image.x < MARGIN_LEFT_RIGHT_PT - 1) {
      figureProblems.push(`左缘 ${image.x.toFixed(2)}pt 侵入左边距`)
    }
    if (image.x + image.width > viewport.width - MARGIN_LEFT_RIGHT_PT + 1) {
      figureProblems.push('右缘越过右边距')
    }
    if (image.y < MARGIN_TOP_BOTTOM_PT - 1) {
      figureProblems.push(`下缘 ${image.y.toFixed(2)}pt 侵入下边距`)
    }
    if (image.y + image.height > viewport.height - MARGIN_TOP_BOTTOM_PT + 1) {
      figureProblems.push('上缘越过上边距')
    }
  }
  record(
    name,
    'figure-block-intact',
    `${PROBE_IMAGE_COUNT} 张满宽 120×90mm 插图各自完整落在单一页，不跨页、不裁切、不缩放`,
    placements
      .map(
        (image) =>
          `第 ${image.page} 页 ${image.width.toFixed(2)}×${image.height.toFixed(2)}pt @(${image.x.toFixed(2)}, ${image.y.toFixed(2)})`,
      )
      .join('；') || '未找到位图',
    figureProblems.length === 0,
    'pdfjs 图形状态矩阵（OPS.transform/paintImageXObject）算位图落点',
  )

  const pinyinItems = pageTexts
    .flat()
    .filter((item) => PINYIN_RE.test(item.str.trim()) && item.str.trim().length > 0)
  const pinyinText = pinyinItems.map((item) => item.str).join(' ')
  const pinyinSizes = pinyinItems.map((item) => item.fontSize).sort((a, b) => a - b)
  const pinyinSizeMedian = pinyinSizes[Math.floor(pinyinSizes.length / 2)]

  if (expectPinyin) {
    const samplesFound = PINYIN_SAMPLES.map((sample) => pinyinText.includes(sample))
    record(
      name,
      'pinyin-present',
      `拼音是真实 PDF 文本（rt 6.6pt），含已知音节 ${PINYIN_SAMPLES.join('/')}`,
      `拼音块 ${pinyinItems.length} 个，字号中位数 ${pinyinSizeMedian?.toFixed(2) ?? '无'}pt；命中 ${PINYIN_SAMPLES.map((s, i) => `${s}=${samplesFound[i]}`).join('，')}`,
      pinyinItems.length >= 20 &&
        Math.abs(pinyinSizeMedian - RT_FONT_PT) <= 0.2 &&
        samplesFound.every(Boolean),
      'pdfjs 文本块字号（transform 缩放）+ 文本抽取',
    )
  } else {
    record(
      name,
      'pinyin-absent',
      '关闭拼音后 PDF 文本零拼音命中（rt{display:none} 从文本层完全消失）',
      `拼音块 ${pinyinItems.length} 个${pinyinItems.length > 0 ? `：${pinyinText.slice(0, 80)}` : ''}`,
      pinyinItems.length === 0,
      'pdfjs 文本抽取 + 纯拉丁/声调字符正则',
    )
  }

  const appUiVisible = allCompact.includes(APP_UI_MARKER)
  const dialogVisible = allCompact.includes(DIALOG_MARKER)
  record(
    name,
    'app-ui-hidden-in-print',
    '@media print 只显示 #print-root：应用 UI 与弹层不进入 PDF',
    `应用占位命中=${appUiVisible}；弹层占位命中=${dialogVisible}`,
    !appUiVisible && !dialogVisible,
    'PDF 文本中检索 fixture 的 UI/弹层标记',
  )

  record(
    name,
    'title-and-meta-on-first-page',
    '首页含完整标题与元信息（生成日期按本地时区）',
    `标题=${allCompact.includes('屋顶上的灯笼')}；元信息=${allCompact.includes('生成于2026-12-02')}`,
    allCompact.includes('屋顶上的灯笼') && allCompact.includes('生成于2026-12-02'),
    'PDF 文本抽取（NFKC 归一化后）',
  )

  record(
    name,
    'end-mark-follows-last-paragraph',
    '末段之后有「— 完 —」（PDF 文本可抽取）',
    `末页文本尾部：${JSON.stringify(allCompact.slice(-40))}`,
    allCompact.includes('—完—'),
    'PDF 文本抽取（compact 后匹配）',
  )

  // 正文 12pt / 行高 1.9：取汉字基线的相邻间距（排除页眉/页脚带与段距）。
  const CJK_RE = /[\u3400-\u9fff\uf900-\ufaff]/
  const sizeSamples = []
  const baselineGaps = []
  for (let i = 0; i < pageTexts.length; i += 1) {
    const body = pageTexts[i].filter(
      (item) => item.fontSize >= 11.5 && !isInMarginBand(item, viewport.height),
    )
    for (const item of body) sizeSamples.push(item.fontSize)
    const baselines = [
      ...new Set(
        body
          .filter((item) => CJK_RE.test(normalizePdfText(item.str)))
          .map((item) => Math.round(item.y * 10) / 10),
      ),
    ].sort((a, b) => a - b)
    for (let j = 1; j < baselines.length; j += 1) {
      baselineGaps.push(Number((baselines[j] - baselines[j - 1]).toFixed(1)))
    }
  }
  sizeSamples.sort((a, b) => a - b)
  const bodySizeMedian = sizeSamples[Math.floor(sizeSamples.length / 2)]
  const gapCounts = new Map()
  for (const gap of baselineGaps) gapCounts.set(gap, (gapCounts.get(gap) ?? 0) + 1)
  const modalGap = [...gapCounts.entries()].sort((a, b) => b[1] - a[1])[0]?.[0]

  const typographyOk = expectPinyin
    ? Math.min(...baselineGaps) >= 22.3
    : Math.abs(modalGap - 22.8) <= 0.5
  record(
    name,
    'body-typography',
    expectPinyin
      ? '正文 12pt（±0.2）；带拼音行不被压行（基线间距不低于 1.9×12pt 的容差下限）'
      : '正文 12pt（±0.2）、行高 12pt×1.9=22.8pt（±0.5）',
    `正文字号中位数 ${bodySizeMedian?.toFixed(2) ?? '无'}pt；相邻基线最常见间距 ${modalGap ?? '无'}pt；最小间距 ${Math.min(...baselineGaps).toFixed(1)}pt`,
    Math.abs(bodySizeMedian - 12) <= 0.2 && typographyOk,
    'pdfjs 文本块字号 + 汉字基线间距统计（排除页眉/页脚带）',
  )

  return { name, pageCount }
}

async function main() {
  await mkdir(TMP_DIR, { recursive: true })

  const summary = []
  summary.push(await assertVariant({ name: 'pinyin-on', expectPinyin: true }))
  summary.push(await assertVariant({ name: 'pinyin-off', expectPinyin: false }))

  const failed = results.filter((item) => !item.passed)
  await writeFile(
    path.join(TMP_DIR, 'results.json'),
    JSON.stringify({ generatedAt: new Date().toISOString(), summary, results }, null, 2),
  )
  console.log(
    `\n${results.length - failed.length}/${results.length} 项通过；页数：${summary
      .map((item) => `${item.name}=${item.pageCount}`)
      .join('，')}`,
  )
  if (failed.length > 0) {
    process.exitCode = 1
  }
}

main().catch((error) => {
  console.error(error)
  process.exitCode = 1
})
