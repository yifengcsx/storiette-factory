// 创作台冒烟：真实构建产物 + 临时 userData，经 CDP 断言
// 「默认 6–7 → 切 8–10 后返回再进恢复 → 灵感 100/101 字按钮边界 →
//  无配置时随机惊喜触发 E_CONFIG_MISSING 并可前往设置」。
//
// 用法：npm run build && node scripts/studio-smoke/run.mjs [--keep]
// 依赖 Node 22+ 的全局 fetch/WebSocket 与本地 Electron 二进制；不调用真实 AI。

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
  console.log(`[studio-smoke] ${message}`)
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

async function waitForTestId(cdp, testId, label, timeoutMs = 15000) {
  await waitFor(
    () => evaluate(cdp, `Boolean(document.querySelector('[data-testid="${testId}"]'))`),
    timeoutMs,
    label,
  )
}

async function click(cdp, selector) {
  const found = await evaluate(
    cdp,
    `(() => {
      const node = document.querySelector(${JSON.stringify(selector)})
      if (node === null) return false
      node.click()
      return true
    })()`,
  )
  check(found === true, `找不到可点击元素：${selector}`)
}

const AGE_BAND_EXPRESSION = `(() => {
  const buttons = [...document.querySelectorAll('[data-testid="age-band"]')]
  return {
    bands: buttons.map((button) => button.dataset.band ?? null),
    labels: buttons.map((button) => button.textContent?.trim() ?? ''),
    pressed: buttons
      .filter((button) => button.getAttribute('aria-pressed') === 'true')
      .map((button) => button.dataset.band ?? null),
  }
})()`

async function waitForAgeBand(cdp, band, label) {
  const state = await waitFor(
    async () => {
      const current = await evaluate(cdp, AGE_BAND_EXPRESSION)
      return current.pressed.length === 1 && current.pressed[0] === band ? current : null
    },
    15000,
    label,
  )
  return state
}

function setInspirationExpression(text) {
  return `(() => {
    const field = document.querySelector('[data-testid="inspiration-input"]')
    if (field === null) return false
    const setter = Object.getOwnPropertyDescriptor(HTMLTextAreaElement.prototype, 'value').set
    setter.call(field, ${JSON.stringify(text)})
    field.dispatchEvent(new Event('input', { bubbles: true }))
    return true
  })()`
}

const INSPIRATION_STATE_EXPRESSION = `(() => {
  const create = document.querySelector('[data-testid="inspiration-create"]')
  const surprise = document.querySelector('[data-testid="surprise-create"]')
  return {
    count: document.querySelector('[data-testid="inspiration-count"]')?.textContent?.trim() ?? null,
    createDisabled: create === null ? null : create.disabled,
    surpriseDisabled: surprise === null ? null : surprise.disabled,
    overLimitVisible: document.body.innerText.includes('灵感最多 100 字'),
  }
})()`

async function waitForInspirationState(cdp, predicate, label) {
  return waitFor(
    async () => {
      const state = await evaluate(cdp, INSPIRATION_STATE_EXPRESSION)
      return predicate(state) ? state : null
    },
    10000,
    label,
  )
}

async function probeStudio() {
  const userDataDir = await mkdtemp(path.join(os.tmpdir(), 'storiette-studio-smoke-'))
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

    // 书架 → 创作台。
    await waitForTestId(cdp, 'library-view', '书架视图', 20000)
    await click(cdp, '[data-testid="library-fab"]')
    await waitForTestId(cdp, 'studio-view', '创作台视图')
    await waitForTestId(cdp, 'studio-input', '输入态')

    // 首次进入：默认 6–7；空灵感时「用这个灵感创作」禁用，「随机惊喜」可用。
    const initialBands = await waitForAgeBand(cdp, '6-7', '默认年龄带 6–7')
    facts.initialBands = initialBands
    const initialControls = await evaluate(cdp, INSPIRATION_STATE_EXPRESSION)
    facts.initialControls = initialControls
    check(initialBands.bands.join(',') === '6-7,8-10', `年龄带档位不符：${initialBands.bands}`)
    check(initialControls.createDisabled === true, '空灵感时「用这个灵感创作」未禁用')
    check(initialControls.surpriseDisabled === false, '空灵感时「随机惊喜」不可用')

    // 切 8–10：即时写 settings。
    await click(cdp, '[data-testid="age-band"][data-band="8-10"]')
    await waitForAgeBand(cdp, '8-10', '切换年龄带 8–10')
    const persisted = await waitFor(
      async () => {
        const band = await evaluate(
          cdp,
          `window.storiette.getSettings().then((result) => (result.ok ? result.data.studio.lastAgeBand : null))`,
        )
        return band === '8-10' ? band : null
      },
      10000,
      '年龄带写入 settings:update',
    )
    facts.persistedAgeBand = persisted

    // 返回书架再进创作台：恢复 8–10。
    await click(cdp, '[data-testid="studio-back"]')
    await waitForTestId(cdp, 'library-view', '返回书架')
    await click(cdp, '[data-testid="library-fab"]')
    await waitForTestId(cdp, 'studio-input', '再次进入创作台')
    const restoredBands = await waitForAgeBand(cdp, '8-10', '再次进入恢复 8–10')
    facts.restoredBands = restoredBands
    check(restoredBands.pressed.join(',') === '8-10', `年龄带未恢复：${restoredBands.pressed}`)

    // 灵感 101 字禁用、100 字启用（Unicode 码点边界）。
    await evaluate(cdp, setInspirationExpression('山'.repeat(101)))
    const overLimit = await waitForInspirationState(
      cdp,
      (state) => state.createDisabled === true && (state.count ?? '').includes('101'),
      '101 字时禁用创作',
    )
    facts.inspiration101 = overLimit
    check(overLimit.createDisabled === true, '101 字时「用这个灵感创作」未禁用')
    check(overLimit.overLimitVisible === true, '101 字时未显示超限提示')

    await evaluate(cdp, setInspirationExpression('山'.repeat(100)))
    const atLimit = await waitForInspirationState(
      cdp,
      (state) => state.createDisabled === false && (state.count ?? '').includes('100'),
      '100 字时启用创作',
    )
    facts.inspiration100 = atLimit
    check(atLimit.createDisabled === false, '100 字时「用这个灵感创作」仍禁用')

    // 无配置时随机惊喜：E_CONFIG_MISSING → 中文提示 + 「前往设置」。
    await click(cdp, '[data-testid="surprise-create"]')
    await waitForTestId(cdp, 'studio-generate-error', '配置缺失提示', 20000)
    const configError = await evaluate(
      cdp,
      `(() => {
        const alert = document.querySelector('[data-testid="studio-generate-error"]')
        const settings = document.querySelector('[data-testid="studio-missing-settings"]')
        return {
          text: alert?.innerText ?? null,
          missingText: document.querySelector('[data-testid="missing-settings"]')?.textContent ?? null,
          hasSettings: settings !== null,
          stillInput: document.querySelector('[data-testid="studio-input"]') !== null,
        }
      })()`,
    )
    facts.configMissing = configError
    check(
      (configError.text ?? '').includes('设置'),
      `配置缺失提示不含「设置」：${configError.text}`,
    )
    check(configError.hasSettings === true, '配置缺失时缺少「前往设置」入口')
    check(
      (configError.missingText ?? '').includes('文本接口'),
      `配置缺失未列出缺失项：${configError.missingText}`,
    )
    check(configError.stillInput === true, '配置缺失后未停留在输入态')

    await click(cdp, '[data-testid="studio-missing-settings"]')
    await waitForTestId(cdp, 'settings-view', '前往设置')
    const finalBody = await evaluate(cdp, `document.body.innerText`)
    facts.leak = /node_modules|\/Users\/|\/home\/|\n\s+at\s/.test(finalBody)
    check(facts.leak === false, '界面文本疑似泄露堆栈/绝对路径')
  } finally {
    cdp?.close()
    started.child.kill('SIGTERM')
    const exit = await waitForExit(started, 15000)
    facts.startupExit = { code: exit.code, signal: exit.signal }
    if (!KEEP) {
      await rm(userDataDir, { recursive: true, force: true })
    }
    if (failures.length > 0 && exit.output.length > 0) {
      console.error('[studio-smoke] 应用输出（截断）：\n' + exit.output)
    }
  }
}

async function main() {
  await probeStudio()

  console.log('\n[studio-smoke] 观察事实：')
  console.log(JSON.stringify(facts, null, 2))

  if (failures.length > 0) {
    console.error('\n[studio-smoke] 失败项：')
    for (const failure of failures) {
      console.error(`- ${failure}`)
    }
    process.exitCode = 1
    return
  }
  console.log(
    '\n[studio-smoke] 通过：默认 6–7、切换后恢复、灵感 100/101 边界、E_CONFIG_MISSING 与设置入口',
  )
}

await main()
