/**
 * 打印稿页眉字面量注入（spec §8.2）。
 *
 * Chromium 156 不支持 `string-set` / `string()`（12 号探针实测），页眉标题
 * 只能由打印视图把 `《标题》` 作为 CSS 字面量写进 `@page` margin box。
 * 标题超过 20 个 Unicode 码点时截断为前 19 个字符 +「…」；首页显示全文。
 */

export const PRINT_BRAND = '小故事工坊'

const HEADER_TITLE_MAX_CODE_POINTS = 20

const MARGIN_BOX_FONT = `font-family: "PingFang SC", "Hiragino Sans GB", "Microsoft YaHei", sans-serif;
          font-size: 8pt;
          color: #7A7468;`

/** 按 Unicode 码点截断；不用 `String.length`，避免代理对被拆开。 */
export function truncateHeaderTitle(title: string): string {
  const codePoints = Array.from(title)
  if (codePoints.length <= HEADER_TITLE_MAX_CODE_POINTS) {
    return title
  }
  return `${codePoints.slice(0, HEADER_TITLE_MAX_CODE_POINTS - 1).join('')}…`
}

/**
 * CSS 字符串转义：`\` → `\\`、`"` → `\"`、换行 → 十六进制转义（尾随空格终止）。
 * 必须先转义反斜杠，否则引号转义会被二次转义。`<` 也做十六进制转义，
 * 防止标题中的 `</style>` 提前关闭注入的 `<style>` 标签（HTML 原始文本元素）。
 */
export function escapeCssString(value: string): string {
  return value
    .replaceAll('\\', '\\\\')
    .replaceAll('"', '\\"')
    .replaceAll('\r', '\\D ')
    .replaceAll('\n', '\\A ')
    .replaceAll('\f', '\\C ')
    .replaceAll('<', '\\3C ')
}

/**
 * 页眉/页脚样式。`@page` 的纸张与页边距在 `print.css` 顶层定义；
 * 这里只注入对标题敏感的 margin box 内容。
 */
export function buildPrintPageStyle(title: string): string {
  const headerTitle = escapeCssString(`《${truncateHeaderTitle(title)}》`)

  return `@page {
  @top-left {
    content: "${headerTitle}";
    ${MARGIN_BOX_FONT}
  }
  @top-right {
    content: "${PRINT_BRAND}";
    ${MARGIN_BOX_FONT}
  }
  @bottom-center {
    content: "第 " counter(page) " 页 / 共 " counter(pages) " 页";
    ${MARGIN_BOX_FONT}
  }
}
@page :first {
  @top-left { content: none; }
  @top-right { content: none; }
}`
}
