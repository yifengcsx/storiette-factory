// 打印能力探针：在 Electron 45.5.0 / Chromium 内用 webContents.printToPDF
// 输出 tmp/print-probe/probe.pdf，并记录环境与网络请求日志。
// 用法：npx electron scripts/print-probe/main.mjs
// 独立于应用：不 import src/，不读写故事库，页面零外部请求。

import { execFileSync } from 'node:child_process'
import { mkdir, writeFile } from 'node:fs/promises'
import os from 'node:os'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { app, BrowserWindow, session } from 'electron'

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..')
const TMP_DIR = path.join(ROOT, 'tmp/print-probe')
const PDF_PATH = path.join(TMP_DIR, 'probe.pdf')
const ENV_PATH = path.join(TMP_DIR, 'environment.json')

const externalRequests = []

function macOSProductVersion() {
  try {
    return execFileSync('sw_vers', ['-productVersion'], { encoding: 'utf8' }).trim()
  } catch {
    return 'unknown'
  }
}

async function renderProbePdf() {
  await mkdir(TMP_DIR, { recursive: true })

  // 零网络：任何 http(s) 请求都被取消并记录，供报告佐证。
  session.defaultSession.webRequest.onBeforeRequest((details, callback) => {
    if (/^https?:/i.test(details.url)) {
      externalRequests.push(details.url)
      callback({ cancel: true })
      return
    }
    callback({})
  })

  const win = new BrowserWindow({
    show: false,
    width: 794,
    height: 1123,
    webPreferences: {
      sandbox: true,
      contextIsolation: true,
      nodeIntegration: false,
    },
  })

  await win.loadFile(path.join(ROOT, 'scripts/print-probe/probe.html'))
  const fontChecks = await win.webContents.executeJavaScript(
    `(async () => {
      await document.fonts.ready
      await Promise.all(Array.from(document.images, (img) => img.decode()))
      const bodyStyle = getComputedStyle(document.body)
      return {
        kaitiSC: document.fonts.check('12pt "Kaiti SC"'),
        pingFangSC: document.fonts.check('8pt "PingFang SC"'),
        bodyFontFamily: bodyStyle.fontFamily,
        bodyFontSize: bodyStyle.fontSize,
        bodyLineHeight: bodyStyle.lineHeight,
      }
    })()`,
  )
  console.log('字体检查：', JSON.stringify(fontChecks))

  const pdf = await win.webContents.printToPDF({
    pageSize: 'A4',
    preferCSSPageSize: true,
    printBackground: true,
    displayHeaderFooter: false,
    margins: { top: 0, bottom: 0, left: 0, right: 0 },
  })

  await writeFile(PDF_PATH, pdf)
  await writeFile(
    ENV_PATH,
    JSON.stringify(
      {
        generatedAt: new Date().toISOString(),
        os: {
          platform: process.platform,
          arch: process.arch,
          release: os.release(),
          macOSProductVersion: macOSProductVersion(),
        },
        electron: process.versions.electron,
        chromium: process.versions.chrome,
        node: process.versions.node,
        fontChecks,
        externalRequests,
      },
      null,
      2,
    ),
  )

  console.log(`PDF 已生成：${PDF_PATH}（${pdf.length} 字节）`)
  console.log(`环境事实已写入：${ENV_PATH}`)
  console.log(`外部网络请求数：${externalRequests.length}`)
  if (externalRequests.length > 0) {
    throw new Error(`探针发起了外部请求：${externalRequests.join(', ')}`)
  }
}

app.whenReady().then(async () => {
  try {
    await renderProbePdf()
    app.exit(0)
  } catch (error) {
    console.error(error)
    app.exit(1)
  }
})
