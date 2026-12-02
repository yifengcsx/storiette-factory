import { renderToStaticMarkup } from 'react-dom/server'
import printCss from '../../src/renderer/src/print/print.css?inline'
import { PrintRoot } from '../../src/renderer/src/print/PrintRoot'
import { PROBE_DOCUMENT } from './entry.fixture'

/**
 * 用真实 `PrintRoot` + 顶层 `print.css` 生成探针页面（含应用 UI 与弹层的
 * 占位标记，用于验证 @media print 只显示 #print-root）。由 render.mjs 写出
 * HTML，再由 Electron 的 printToPDF 真实出 PDF。
 */
export const APP_UI_MARKER = 'APPUI-MARKER-SHOULD-NOT-PRINT'
export const DIALOG_MARKER = 'PRINTDIALOG-MARKER-SHOULD-NOT-PRINT'

export function renderPrintViewHtml(includePinyin: boolean): string {
  const document = { ...PROBE_DOCUMENT, includePinyin }
  const markup = renderToStaticMarkup(
    <PrintRoot document={document} includePinyin={includePinyin} />,
  )

  // 模拟夜间模式的浅色策略：body 带夜间配色，打印规则必须覆盖为白底深字。
  return `<!doctype html>
<html lang="zh-CN">
  <head>
    <meta charset="utf-8" />
    <title>打印稿视图探针 · ${includePinyin ? 'pinyin-on' : 'pinyin-off'}</title>
    <style>${printCss}</style>
  </head>
  <body class="night" style="background:#262B22;color:#E7E9DC">
    <div id="root">
      <main>应用界面占位（不应出现在 PDF）${APP_UI_MARKER}</main>
      <div role="dialog" aria-label="打印弹层">弹层占位（不应出现在 PDF）${DIALOG_MARKER}</div>
    </div>
    <div id="print-root">${markup}</div>
  </body>
</html>`
}

export { PROBE_DOCUMENT, PROBE_IMAGE_COUNT, PROBE_TITLE } from './entry.fixture'
