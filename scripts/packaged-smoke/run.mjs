// 打包产物冒烟（发布门禁②）：对 electron-builder 产出的 .app 断言包内静态事实与关键路径。
// 用法：npm run dist:mac && npm run smoke:packaged [-- --app=<path>] [--keep]
// 依赖 Playwright-Electron 与本地 dist 产物；不访问真实用户库与真实密钥。

import { execFileSync } from 'node:child_process'
import { existsSync, mkdirSync } from 'node:fs'
import { mkdtemp, readFile, rm, writeFile } from 'node:fs/promises'
import os from 'node:os'
import path from 'node:path'
import { _electron as electron } from 'playwright'

const ROOT = path.resolve(import.meta.dirname, '../..')
const KEEP = process.argv.includes('--keep')
const appArg = process.argv.find((arg) => arg.startsWith('--app='))
const APP_PATH = path.resolve(
  ROOT,
  appArg?.slice('--app='.length) ?? 'dist/mac-arm64/小故事工坊.app',
)
const EVIDENCE_DIR = path.join(ROOT, 'tmp/packaged-smoke')

const failures = []
const facts = {}

function check(condition, message) {
  if (!condition) {
    failures.push(message)
  }
}

function log(message) {
  console.log(`[packaged-smoke] ${message}`)
}

function readPlist(plistPath) {
  return JSON.parse(
    execFileSync('plutil', ['-convert', 'json', '-o', '-', plistPath], { encoding: 'utf8' }),
  )
}

async function readAsarPackageJson(asarPath) {
  const buf = await readFile(asarPath)
  const headerStart = buf.subarray(0, 8192).toString('latin1').indexOf('{"files"')
  if (headerStart < 0) {
    throw new Error('asar 头未找到')
  }
  const jsonSize = buf.readUInt32LE(headerStart - 4)
  const header = JSON.parse(buf.subarray(headerStart, headerStart + jsonSize).toString('utf8'))
  const dataStart = 8 + buf.readUInt32LE(4)
  const entry = header.files['package.json']
  const offset = Number.parseInt(entry.offset, 10)
  return JSON.parse(
    buf.subarray(dataStart + offset, dataStart + offset + entry.size).toString('utf8'),
  )
}

async function probeStatic() {
  check(existsSync(APP_PATH), `应用包不存在：${APP_PATH}`)
  if (!existsSync(APP_PATH)) {
    return
  }
  const contents = path.join(APP_PATH, 'Contents')
  const info = readPlist(path.join(contents, 'Info.plist'))
  facts.bundle = {
    name: info.CFBundleName,
    id: info.CFBundleIdentifier,
    shortVersion: info.CFBundleShortVersionString,
    executable: info.CFBundleExecutable,
  }
  check(info.CFBundleName === '小故事工坊', `CFBundleName 不符：${info.CFBundleName}`)
  check(
    info.CFBundleIdentifier === 'com.storiette.factory',
    `CFBundleIdentifier 不符：${info.CFBundleIdentifier}`,
  )
  check(info.CFBundleShortVersionString === '1.1.0', `版本不符：${info.CFBundleShortVersionString}`)

  const iconName = String(info.CFBundleIconFile ?? '')
  const iconFile = iconName.endsWith('.icns') ? iconName : `${iconName}.icns`
  const iconPath = path.join(contents, 'Resources', iconFile)
  facts.icon = { name: iconName, exists: existsSync(iconPath) }
  check(iconName.length > 0 && facts.icon.exists, `Info.plist 指向的图标不存在：${iconPath}`)

  const asarPkg = await readAsarPackageJson(path.join(contents, 'Resources/app.asar'))
  facts.asar = { name: asarPkg.name, productName: asarPkg.productName, version: asarPkg.version }
  check(asarPkg.version === '1.1.0', `asar 内版本不符：${asarPkg.version}`)

  facts.codeSignature = existsSync(path.join(contents, '_CodeSignature'))
}

async function probeLaunch() {
  const executablePath = path.join(APP_PATH, 'Contents/MacOS/小故事工坊')
  check(existsSync(executablePath), `可执行文件不存在：${executablePath}`)
  if (!existsSync(executablePath)) {
    return
  }

  const userDataDir = await mkdtemp(path.join(os.tmpdir(), 'storiette-packaged-smoke-'))
  mkdirSync(EVIDENCE_DIR, { recursive: true })
  const env = { ...process.env, STORIETTE_E2E: '1', STORIETTE_USER_DATA_DIR: userDataDir }
  delete env.STORIETTE_IMAGE_BASE_URL

  let app = null
  let output = ''
  try {
    log(`启动打包应用：${APP_PATH}`)
    app = await electron.launch({ executablePath, cwd: os.tmpdir(), env, timeout: 60000 })
    const proc = app.process()
    proc.stdout?.on('data', (chunk) => {
      output += String(chunk)
    })
    proc.stderr?.on('data', (chunk) => {
      output += String(chunk)
    })

    const page = await app.firstWindow()
    await page.waitForSelector('[data-testid="library-view"]', { timeout: 60000 })
    await page.waitForSelector('[data-testid="empty-library"]', { timeout: 20000 })
    const emptyText = await page.locator('[data-testid="empty-library"]').innerText()
    facts.emptyText = emptyText
    check(emptyText.includes('书架还空着'), `空库文案不符：${emptyText}`)

    const ipc = await page.evaluate(async () => {
      const library = await window.storiette.listStories({})
      const settings = await window.storiette.getSettings()
      return {
        libraryOk: library.ok,
        storyCount: library.ok && Array.isArray(library.data) ? library.data.length : null,
        settingsOk: settings.ok,
      }
    })
    facts.ipc = ipc
    check(
      ipc.libraryOk === true && ipc.storyCount === 0,
      `空库 listStories 异常：${JSON.stringify(ipc)}`,
    )
    check(ipc.settingsOk === true, 'getSettings 调用失败')

    await page.click('[data-testid="library-settings"]')
    await page.waitForSelector('[data-testid="settings-view"]', { timeout: 20000 })
    facts.settingsView = true

    facts.userData = {
      dbExists: existsSync(path.join(userDataDir, 'library.db')),
      logExists: existsSync(path.join(userDataDir, 'logs/main.log')),
    }
    check(facts.userData.dbExists, '隔离 profile 内未创建 library.db')
    check(facts.userData.logExists, '隔离 profile 内未创建日志文件')

    await page.screenshot({
      path: path.join(EVIDENCE_DIR, 'packaged-settings.png'),
      fullPage: true,
    })
  } finally {
    if (app !== null) {
      try {
        await app.close()
      } catch (error) {
        check(false, `应用关闭失败：${error instanceof Error ? error.message : String(error)}`)
      }
    }
    const errorLines = output
      .split('\n')
      .filter((line) =>
        /uncaught|unhandledrejection|a javascript error occurred in the main process|typeerror:/i.test(
          line,
        ),
      )
    facts.mainProcessErrorLines = errorLines.slice(0, 20)
    check(errorLines.length === 0, `主进程输出疑似错误：${errorLines.slice(0, 3).join(' | ')}`)

    mkdirSync(EVIDENCE_DIR, { recursive: true })
    await writeFile(path.join(EVIDENCE_DIR, 'main-process.log'), output)
    if (!KEEP) {
      await rm(userDataDir, { recursive: true, force: true })
    }
  }
}

async function main() {
  await probeStatic()
  await probeLaunch()

  mkdirSync(EVIDENCE_DIR, { recursive: true })
  await writeFile(
    path.join(EVIDENCE_DIR, 'summary.json'),
    JSON.stringify({ facts, failures }, null, 2),
  )

  console.log('\n[packaged-smoke] 观察事实：')
  console.log(JSON.stringify(facts, null, 2))

  if (failures.length > 0) {
    console.error('\n[packaged-smoke] 失败项：')
    for (const failure of failures) {
      console.error(`- ${failure}`)
    }
    process.exitCode = 1
    return
  }
  console.log('\n[packaged-smoke] 通过：包内静态事实、启动、空库、IPC、设置页、主进程输出')
}

await main()
