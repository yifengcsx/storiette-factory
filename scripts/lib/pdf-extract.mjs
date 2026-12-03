// 打印探针共用的 PDF 抽取：文本归一化、页面文本块、位图落点。
//
// 两个探针（print-probe / print-view-probe）此前各复制一份；这里只保留
// pdfjs-dist 的纯读取逻辑，不包含任何断言或页面尺寸常量。

import { OPS } from 'pdfjs-dist/legacy/build/pdf.mjs'

/**
 * 楷体/苹方子集字体的 ToUnicode 会把部分汉字映射为康熙部首（U+2F00–U+2FDF）
 * 或 CJK 部首补充（U+2EDA「⻚」）。NFKC 可还原康熙部首，U+2EDA 需显式映射。
 * 这是文本抽取层的归一化，不影响版面与视觉。
 */
export function normalizePdfText(text) {
  return text.normalize('NFKC').replaceAll('\u2eda', '页')
}

/** 抽取一页的文本块（含坐标与字号），供页眉/页脚带与拼音判定使用。 */
export async function getTextItems(page) {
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

/** 追踪 PDF 图形状态矩阵，得到每个位图的实际落点（pt，原点在页面左下）。 */
export async function getImagePlacements(page) {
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
