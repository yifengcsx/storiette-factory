// 书架冒烟：真实构建产物 + 临时 userData，经 CDP 断言
// 「启动即书架 / 25 chips / 空库与筛选空态 / 设置与浮动按钮 / 880×600」。
//
// 用法：npm run build && node scripts/library-smoke/run.mjs [--keep]
// 依赖 Node 22+ 的全局 fetch/WebSocket 与本地 Electron 二进制。

import { spawn } from 'node:child_process'
import { mkdtemp, rm } from 'node:fs/promises'
import net from 'node:net'
import os from 'node:os'
import path from 'node:path'
import electronPath from 'electron'

const ROOT = path.resolve(import.meta.dirname, '../..')
const KEEP = process.argv.includes('--keep')

const failures = []
const facts = {}

function check(condition, message) {
  if (!condition) {
    failures.push(message)
  }
}

function log(message) {
  console.log(`[library-smoke] ${message}`)
}

async function freePort() {
  const server = net.createServer()
  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve))
  const address = server.address()
  const port = typeof address === 'object' && address !== null ? address.port : 0
  await new Promise((resolve) => server.close(resolve))
  return port
}

function startElectron(args, userDataDir) {
  const child = spawn(electronPath, args, {
    cwd: ROOT,
    env: {
      ...process.env,
      STORIETTE_E2E: '1',
      STORIETTE_USER_DATA_DIR: userDataDir,
      ELECTRON_DISABLE_SECURITY_WARNINGS: 'true',
    },
    stdio: ['ignore', 'pipe', 'pipe'],
  })
  let output = ''
  const collect = (chunk) => {
    output += String(chunk)
    if (output.length > 20000) {
      output = output.slice(-20000)
    }
  }
  child.stdout.on('data', collect)
  child.stderr.on('data', collect)
  return { child, output: () => output }
}

function waitForExit(started, timeoutMs) {
  return new Promise((resolve) => {
    const timer = setTimeout(() => {
      started.child.kill('SIGKILL')
    }, timeoutMs)
    started.child.once('exit', (code, signal) => {
      clearTimeout(timer)
      resolve({ code, signal, output: started.output() })
    })
  })
}

async function fetchPageTarget(port) {
  const response = await fetch(`http://127.0.0.1:${port}/json/list`)
  const targets = await response.json()
  return targets.find((target) => target.type === 'page' && target.webSocketDebuggerUrl)
}

async function waitFor(condition, timeoutMs, label, intervalMs = 100) {
  const deadline = Date.now() + timeoutMs
  let lastError = null
  while (Date.now() < deadline) {
    try {
      const value = await condition()
      if (value) {
        return value
      }
    } catch (error) {
      lastError = error
    }
    await new Promise((resolve) => setTimeout(resolve, intervalMs))
  }
  throw new Error(
    `等待超时：${label}${lastError === null ? '' : `（最后错误：${lastError.message}）`}`,
  )
}

function connectCdp(webSocketUrl) {
  return new Promise((resolve, reject) => {
    const socket = new WebSocket(webSocketUrl)
    const pending = new Map()
    let nextId = 1

    const send = (method, params = {}) =>
      new Promise((resolveCall, rejectCall) => {
        const id = nextId
        nextId += 1
        pending.set(id, { resolve: resolveCall, reject: rejectCall })
        socket.send(JSON.stringify({ id, method, params }))
      })

    socket.addEventListener('open', () => resolve({ send, close: () => socket.close() }))
    socket.addEventListener('error', () => reject(new Error('CDP WebSocket 连接失败')))
    socket.addEventListener('message', (event) => {
      const message = JSON.parse(event.data)
      const call = pending.get(message.id)
      if (call === undefined) {
        return
      }
      pending.delete(message.id)
      if (message.error !== undefined) {
        call.reject(new Error(message.error.message))
      } else {
        call.resolve(message.result)
      }
    })
  })
}

async function evaluate(cdp, expression) {
  const response = await cdp.send('Runtime.evaluate', {
    expression,
    awaitPromise: true,
    returnByValue: true,
  })
  if (response.exceptionDetails !== undefined) {
    throw new Error(`页面求值异常：${response.exceptionDetails.text ?? 'unknown'}`)
  }
  return response.result.value
}

const INITIAL_STATE_EXPRESSION = `(() => {
  const chips = [...document.querySelectorAll('[data-testid="tag-chip"]')]
  const empty = document.querySelector('[data-testid="empty-library"]')
  const fab = document.querySelector('[data-testid="library-fab"]')
  const settings = document.querySelector('[data-testid="library-settings"]')
  const bodyText = document.body.innerText
  return {
    workspaceTitle: document.querySelector('h1')?.textContent?.trim() ?? null,
    hasLibrary: Boolean(document.querySelector('[data-testid="library-view"]')),
    hasAside: Boolean(document.querySelector('aside')),
    hasNav: Boolean(document.querySelector('nav')),
    hasFab: fab !== null,
    fabText: fab?.textContent?.replace(/\\s+/g, ' ').trim() ?? null,
    hasSettings: settings !== null,
    settingsText: settings?.textContent?.trim() ?? null,
    chipCount: chips.length,
    chipLabels: chips.map((chip) => chip.textContent?.trim() ?? ''),
    emptyText: empty?.innerText ?? null,
    hasSkeleton: Boolean(document.querySelector('[data-testid="library-skeleton"]')),
    bodyBackground: getComputedStyle(document.body).backgroundColor,
    fabBackground: fab === null ? null : getComputedStyle(fab).backgroundColor,
    stackLeak: /node_modules|\\n\\s+at\\s|Error:/.test(bodyText),
    bodyText,
  }
})()`

const LAYOUT_EXPRESSION = `(() => {
  const fab = document.querySelector('[data-testid="library-fab"]')?.getBoundingClientRect()
  return {
    innerWidth: window.innerWidth,
    innerHeight: window.innerHeight,
    scrollWidth: document.documentElement.scrollWidth,
    fab: fab ? { left: fab.left, top: fab.top, right: fab.right, bottom: fab.bottom } : null,
    horizontalOverflow: document.documentElement.scrollWidth > window.innerWidth + 1,
    fabInViewport:
      fab !== undefined &&
      fab.left >= 0 &&
      fab.top >= 0 &&
      fab.right <= window.innerWidth &&
      fab.bottom <= window.innerHeight,
  }
})()`

async function waitForTestId(cdp, testId, label, timeoutMs = 15000) {
  await waitFor(
    () => evaluate(cdp, `Boolean(document.querySelector('[data-testid="${testId}"]'))`),
    timeoutMs,
    label,
  )
}

async function probeLibrary() {
  const userDataDir = await mkdtemp(path.join(os.tmpdir(), 'storiette-library-smoke-'))
  const port = await freePort()
  log(`启动构建产物：userData=${userDataDir} CDP=${port}`)

  const started = startElectron(['.', `--remote-debugging-port=${port}`], userDataDir)
  let cdp = null
  try {
    const target = await waitFor(() => fetchPageTarget(port), 30000, '页面调试目标')
    cdp = await connectCdp(target.webSocketDebuggerUrl)
    await cdp.send('Runtime.enable')
    await waitFor(
      () => evaluate(cdp, `typeof window.storiette === 'object'`),
      20000,
      'window.storiette 注入',
    )

    // 启动后直接进入空书架（临时 userData 无故事）。
    await waitForTestId(cdp, 'empty-library', '空库状态', 20000)
    const initial = await evaluate(cdp, INITIAL_STATE_EXPRESSION)
    facts.initial = {
      workspaceTitle: initial.workspaceTitle,
      hasLibrary: initial.hasLibrary,
      hasAside: initial.hasAside,
      hasNav: initial.hasNav,
      hasFab: initial.hasFab,
      fabText: initial.fabText,
      hasSettings: initial.hasSettings,
      settingsText: initial.settingsText,
      chipCount: initial.chipCount,
      emptyText: initial.emptyText,
      hasSkeleton: initial.hasSkeleton,
      bodyBackground: initial.bodyBackground,
      fabBackground: initial.fabBackground,
      stackLeak: initial.stackLeak,
    }

    check(initial.workspaceTitle === '书架', `启动标题不是「书架」：${initial.workspaceTitle}`)
    check(initial.hasLibrary === true, '未找到书架视图')
    check(initial.hasAside === false, '书架出现侧栏 <aside>')
    check(initial.hasNav === false, '书架出现常驻 <nav>')
    check(initial.hasFab === true, '缺少右下浮动「写新故事」按钮')
    check((initial.fabText ?? '').includes('写新故事'), `浮动按钮文案不符：${initial.fabText}`)
    check(initial.hasSettings === true, '缺少右上「设置」按钮')
    check(initial.settingsText === '设置', `设置按钮文案不符：${initial.settingsText}`)
    check(initial.chipCount === 25, `主题标签 chips 不是 25 个：${initial.chipCount}`)
    check(
      ['勇气', '好奇心', '身份与归属'].every((label) => initial.chipLabels.includes(label)),
      `标签 chips 缺少核心主题：${initial.chipLabels.join('、')}`,
    )
    check((initial.emptyText ?? '').includes('书架还空着'), `空库文案不符：${initial.emptyText}`)
    check(
      (initial.emptyText ?? '').includes('写第一篇故事'),
      `空库缺少「写第一篇故事」：${initial.emptyText}`,
    )
    check(initial.hasSkeleton === false, '空库状态仍停留在骨架屏')
    check(
      initial.bodyBackground === 'rgb(244, 241, 232)',
      `页面背景未应用纸色：#F4F1E8（实际 ${initial.bodyBackground}）`,
    )
    check(
      initial.fabBackground === 'rgb(46, 42, 36)',
      `浮动按钮未应用墨色：#2E2A24（实际 ${initial.fabBackground}）`,
    )
    check(initial.stackLeak === false, '界面文本疑似泄露堆栈/路径')

    // 880×600：无横向溢出，浮动按钮在视口内。
    await cdp.send('Emulation.setDeviceMetricsOverride', {
      width: 880,
      height: 600,
      deviceScaleFactor: 1,
      mobile: false,
    })
    const layout = await evaluate(cdp, LAYOUT_EXPRESSION)
    facts.layout880x600 = layout
    check(
      layout.innerWidth === 880 && layout.innerHeight === 600,
      `视口未生效：${layout.innerWidth}×${layout.innerHeight}`,
    )
    check(layout.horizontalOverflow === false, `880×600 出现横向溢出：${layout.scrollWidth}px`)
    check(layout.fabInViewport === true, `880×600 浮动按钮超出视口：${JSON.stringify(layout.fab)}`)

    // 点击「勇气」chip：走 story:list({tag})，空库 → 筛选空态。
    const clicked = await evaluate(
      cdp,
      `(() => {
        const chip = [...document.querySelectorAll('[data-testid="tag-chip"]')].find(
          (node) => node.dataset.tag === '勇气',
        )
        chip?.click()
        return Boolean(chip)
      })()`,
    )
    check(clicked === true, '找不到「勇气」标签 chip')
    await waitForTestId(cdp, 'empty-filter', '筛选空态')
    const filtered = await evaluate(
      cdp,
      `(async () => {
        // 等 chip 的 transition-colors 结束，再取选中态背景色。
        await new Promise((resolve) => setTimeout(resolve, 250))
        const chip = [...document.querySelectorAll('[data-testid="tag-chip"]')].find(
          (node) => node.dataset.tag === '勇气',
        )
        return {
          emptyText: document.querySelector('[data-testid="empty-filter"]')?.innerText ?? null,
          clearText: document.querySelector('[data-testid="clear-filter"]')?.textContent?.trim() ?? null,
          chipPressed: chip?.getAttribute('aria-pressed') ?? null,
          chipBackground: chip === undefined ? null : getComputedStyle(chip).backgroundColor,
          libraryEmptyGone: document.querySelector('[data-testid="empty-library"]') === null,
        }
      })()`,
    )
    facts.filterEmpty = filtered
    check((filtered.emptyText ?? '').includes('勇气'), `筛选空态未指明标签：${filtered.emptyText}`)
    check(
      (filtered.emptyText ?? '').includes('清除筛选'),
      `筛选空态缺少「清除筛选」：${filtered.emptyText}`,
    )
    check(filtered.chipPressed === 'true', '筛选后 chip 未处于选中态')
    check(
      filtered.chipBackground === 'rgb(111, 127, 79)',
      `选中 chip 未应用强调色：#6F7F4F（实际 ${filtered.chipBackground}）`,
    )
    check(filtered.libraryEmptyGone === true, '筛选空态与库空态同时出现')

    // 清除筛选 → 回到库空态。
    await evaluate(cdp, `document.querySelector('[data-testid="clear-filter"]')?.click()`)
    await waitForTestId(cdp, 'empty-library', '清除筛选后的库空态')

    // 设置入口 → 返回书架。
    await evaluate(cdp, `document.querySelector('[data-testid="library-settings"]')?.click()`)
    await waitForTestId(cdp, 'settings-view', '设置视图')
    const settings = await evaluate(
      cdp,
      `({
        hasBack: Boolean(document.querySelector('[data-testid="settings-back"]')),
        text: document.querySelector('[data-testid="settings-view"]')?.innerText ?? null,
      })`,
    )
    facts.settingsView = settings
    check(settings.hasBack === true, '设置视图缺少返回书架入口')
    await evaluate(cdp, `document.querySelector('[data-testid="settings-back"]')?.click()`)
    await waitForTestId(cdp, 'library-view', '从设置返回书架')

    // 浮动按钮 → 创作台 → 返回书架。
    await evaluate(cdp, `document.querySelector('[data-testid="library-fab"]')?.click()`)
    await waitForTestId(cdp, 'studio-view', '创作台视图')
    const studio = await evaluate(
      cdp,
      `({
        hasBack: Boolean(document.querySelector('[data-testid="studio-back"]')),
        text: document.querySelector('[data-testid="studio-view"]')?.innerText ?? null,
      })`,
    )
    facts.studioView = studio
    check(studio.hasBack === true, '创作台视图缺少返回书架入口')
    await evaluate(cdp, `document.querySelector('[data-testid="studio-back"]')?.click()`)
    await waitForTestId(cdp, 'library-view', '从创作台返回书架')

    // 返回后书架应重新拉取（空库态再次出现，非白屏）。
    await waitForTestId(cdp, 'empty-library', '返回书架后的空库态')
    const finalText = await evaluate(cdp, `document.body.innerText`)
    check(finalText.includes('书架'), '返回书架后正文为空壳')
  } finally {
    cdp?.close()
    started.child.kill('SIGTERM')
    const exit = await waitForExit(started, 15000)
    facts.startupExit = { code: exit.code, signal: exit.signal }
    if (!KEEP) {
      await rm(userDataDir, { recursive: true, force: true })
    }
    if (failures.length > 0 && exit.output.length > 0) {
      console.error('[library-smoke] 应用输出（截断）：\n' + exit.output)
    }
  }
}

async function main() {
  await probeLibrary()

  console.log('\n[library-smoke] 观察事实：')
  console.log(JSON.stringify(facts, null, 2))

  if (failures.length > 0) {
    console.error('\n[library-smoke] 失败项：')
    for (const failure of failures) {
      console.error(`- ${failure}`)
    }
    process.exitCode = 1
    return
  }
  console.log('\n[library-smoke] 通过：启动即书架、25 chips、两种空态、设置/浮动入口、880×600 布局')
}

await main()
