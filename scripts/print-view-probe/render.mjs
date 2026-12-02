#!/usr/bin/env node
// 打印稿视图探针 · 第一步：用真实 PrintRoot + 顶层 print.css 生成打印页面。
// 通过 Vite SSR 加载 TSX（复用应用同一套 React 组件与 CSS），输出到 tmp/
// （tmp/ 不入库）。第二步见 main.mjs（Electron printToPDF），第三步见
// assert-pdf.mjs（pdfjs-dist 断言）。
//
// 用法：node scripts/print-view-probe/render.mjs

import { mkdir, writeFile } from 'node:fs/promises'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { createServer } from 'vite'

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..')
const TMP_DIR = path.join(ROOT, 'tmp/print-view-probe')

async function main() {
  await mkdir(TMP_DIR, { recursive: true })

  const server = await createServer({
    configFile: false,
    root: ROOT,
    logLevel: 'error',
    appType: 'custom',
    server: { middlewareMode: true },
    resolve: { alias: { '@core': path.join(ROOT, 'src/core') } },
  })

  try {
    const entry = await server.ssrLoadModule('/scripts/print-view-probe/entry.tsx')
    const runner = await server.ssrLoadModule('/src/main/print/print-runner.ts')

    for (const includePinyin of [true, false]) {
      const name = includePinyin ? 'pinyin-on' : 'pinyin-off'
      const html = entry.renderPrintViewHtml(includePinyin)
      await writeFile(path.join(TMP_DIR, `${name}.html`), html)
      console.log(`已生成 ${name}.html（${Buffer.byteLength(html)} 字节）`)
    }

    // 与主进程 runner 共用同一份 printToPDF 参数，避免探针与实现漂移。
    const options = runner.buildPdfPrintOptions()
    await writeFile(path.join(TMP_DIR, 'print-options.json'), JSON.stringify(options, null, 2))
    console.log('printToPDF 参数：', JSON.stringify(options))
    console.log('fixture 标题：', entry.PROBE_TITLE, '；插图数：', entry.PROBE_IMAGE_COUNT)
  } finally {
    await server.close()
  }
}

main().catch((error) => {
  console.error(error)
  process.exitCode = 1
})
