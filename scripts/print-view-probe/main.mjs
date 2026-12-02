// 打印稿视图探针 · 第二步：在 Electron 45.5.0（Chromium 156）里用真实
// printToPDF 输出两份 PDF（拼音开/关）。参数来自 render.mjs 写出的
// print-options.json（由主进程 runner 的 buildPdfPrintOptions 生成）。
// 用法：npx electron scripts/print-view-probe/main.mjs
// 产物：tmp/print-view-probe/{pinyin-on,pinyin-off}.pdf + environment.json。

import { mkdir, readFile, writeFile } from 'node:fs/promises'
import os from 'node:os'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { app, BrowserWindow, session } from 'electron'

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..')
const TMP_DIR = path.join(ROOT, 'tmp/print-view-probe')
const ENV_PATH = path.join(TMP_DIR, 'environment.json')

const externalRequests = []

async function renderVariant(win, name, options) {
  const htmlPath = path.join(TMP_DIR, `${name}.html`)
  await win.loadFile(htmlPath)

  const readiness = await win.webContents.executeJavaScript(
    `(async () => {
      await document.fonts.ready
      const root = document.getElementById('print-root')
      const images = Array.from(root ? root.querySelectorAll('img') : [])
      await Promise.all(images.map((img) => img.decode()))
      return {
        images: images.length,
        rootClass: root ? root.firstElementChild?.className ?? '' : '',
        rootDisplayOnScreen: root ? getComputedStyle(root).display : 'missing',
        appUiDisplayOnScreen: getComputedStyle(document.getElementById('root')).display,
        kaitiSC: document.fonts.check('12pt "Kaiti SC"'),
        pingFangSC: document.fonts.check('8pt "PingFang SC"'),
      }
    })()`,
  )

  const pdf = await win.webContents.printToPDF(options)
  const pdfPath = path.join(TMP_DIR, `${name}.pdf`)
  await writeFile(pdfPath, pdf)
  console.log(`${name}: ${readiness.images} 张插图，${pdf.length} 字节 → ${pdfPath}`)
  return readiness
}

async function main() {
  await mkdir(TMP_DIR, { recursive: true })
  const options = JSON.parse(await readFile(path.join(TMP_DIR, 'print-options.json'), 'utf8'))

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

  const variants = {}
  for (const name of ['pinyin-on', 'pinyin-off']) {
    variants[name] = await renderVariant(win, name, options)
  }

  await writeFile(
    ENV_PATH,
    JSON.stringify(
      {
        generatedAt: new Date().toISOString(),
        os: { platform: process.platform, arch: process.arch, release: os.release() },
        electron: process.versions.electron,
        chromium: process.versions.chrome,
        node: process.versions.node,
        printOptions: options,
        variants,
        externalRequests,
      },
      null,
      2,
    ),
  )

  console.log(`环境事实已写入：${ENV_PATH}`)
  console.log(`外部网络请求数：${externalRequests.length}`)
  if (externalRequests.length > 0) {
    throw new Error(`探针发起了外部请求：${externalRequests.join(', ')}`)
  }
}

app.whenReady().then(async () => {
  try {
    await main()
    app.exit(0)
  } catch (error) {
    console.error(error)
    app.exit(1)
  }
})
