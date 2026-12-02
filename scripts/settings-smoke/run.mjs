// 设置页冒烟：真实构建产物 + 临时 userData，经 CDP 断言
// 「两节字段 / 表单校验 / 保存与尾号提示 / 清除 / 图片花费确认取消 / 880×600」。
//
// 用法：npm run build && node scripts/settings-smoke/run.mjs [--keep]
// 依赖 Node 22+ 的全局 fetch/WebSocket 与本地 Electron 二进制。
//
// 网络边界：文本连接在未配置时走 E_CONFIG_MISSING（不发真实调用）；
// 图片测试只验证确认层与取消路径，取消后不应发起任何请求。

import { spawn } from 'node:child_process'
import { mkdtemp, rm } from 'node:fs/promises'
import net from 'node:net'
import os from 'node:os'
import path from 'node:path'
import electronPath from 'electron'

const ROOT = path.resolve(import.meta.dirname, '../..')
const KEEP = process.argv.includes('--keep')
const FAKE_TEXT_KEY = 'sk-smoke-abcdefghijkl12'
const FAKE_KEY_TAIL = 'kl12'

const failures = []
const facts = {}

function check(condition, message) {
  if (!condition) {
    failures.push(message)
  }
}

function log(message) {
  console.log(`[settings-smoke] ${message}`)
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
    // 子进程可能在本函数挂载监听前就已退出；先查一次终态，避免永久等待。
    if (started.child.exitCode !== null || started.child.signalCode !== null) {
      resolve({
        code: started.child.exitCode,
        signal: started.child.signalCode,
        output: started.output(),
      })
      return
    }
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

async function textOf(cdp, testId) {
  return evaluate(cdp, `document.querySelector('[data-testid="${testId}"]')?.innerText ?? null`)
}

async function dataState(cdp, testId) {
  return evaluate(cdp, `document.querySelector('[data-testid="${testId}"]')?.dataset.state ?? null`)
}

/** 走原生 value setter + input 事件，确保 React 受控输入收到 onChange。 */
async function fillInput(cdp, testId, value) {
  const filled = await evaluate(
    cdp,
    `(() => {
      const input = document.querySelector('[data-testid="${testId}"]')
      if (input === null) return false
      const setter = Object.getOwnPropertyDescriptor(window.HTMLInputElement.prototype, 'value').set
      setter.call(input, ${JSON.stringify(value)})
      input.dispatchEvent(new Event('input', { bubbles: true }))
      return true
    })()`,
  )
  check(filled === true, `找不到输入框：${testId}`)
}

async function click(cdp, testId) {
  const clicked = await evaluate(
    cdp,
    `(() => {
      const node = document.querySelector('[data-testid="${testId}"]')
      if (node === null) return false
      node.click()
      return true
    })()`,
  )
  check(clicked === true, `找不到可点击元素：${testId}`)
}

const SETTINGS_FACTS_EXPRESSION = `(() => {
  const bodyText = document.body.innerText
  const inputs = [...document.querySelectorAll('input')]
  return {
    title: document.querySelector('h1')?.textContent?.trim() ?? null,
    hasTextSection: Boolean(document.querySelector('[data-testid="settings-text-section"]')),
    hasImageSection: Boolean(document.querySelector('[data-testid="settings-image-section"]')),
    hasDataSection: Boolean(document.querySelector('[data-testid="settings-data-section"]')),
    imageModel: document.querySelector('[data-testid="settings-image-model"]')?.textContent?.trim() ?? null,
    baseUrlPlaceholder: document.querySelector('[data-testid="settings-text-base-url"]')?.getAttribute('placeholder') ?? null,
    modelPlaceholder: document.querySelector('[data-testid="settings-text-model"]')?.getAttribute('placeholder') ?? null,
    textKeyPlaceholder: document.querySelector('[data-testid="settings-text-api-key"]')?.getAttribute('placeholder') ?? null,
    textKeyType: document.querySelector('[data-testid="settings-text-api-key"]')?.getAttribute('type') ?? null,
    inputValues: inputs.map((input) => input.value),
    bodyText,
    stackLeak: /node_modules|\\n\\s+at\\s|Error:/.test(bodyText),
    plainKeyLeak: inputs.some((input) => input.value.includes('sk-smoke')) || bodyText.includes('sk-smoke'),
    cipherLeak: document.documentElement.outerHTML.includes('enc:v1:'),
  }
})()`

async function probeSettings() {
  const userDataDir = await mkdtemp(path.join(os.tmpdir(), 'storiette-settings-smoke-'))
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

    await waitForTestId(cdp, 'empty-library', '书架空态', 20000)
    await click(cdp, 'library-settings')
    await waitForTestId(cdp, 'settings-view', '设置视图')
    await waitForTestId(cdp, 'settings-save', '设置加载完成')

    const initial = await evaluate(cdp, SETTINGS_FACTS_EXPRESSION)
    facts.initial = {
      title: initial.title,
      hasTextSection: initial.hasTextSection,
      hasImageSection: initial.hasImageSection,
      hasDataSection: initial.hasDataSection,
      imageModel: initial.imageModel,
      baseUrlPlaceholder: initial.baseUrlPlaceholder,
      modelPlaceholder: initial.modelPlaceholder,
      textKeyPlaceholder: initial.textKeyPlaceholder,
      textKeyType: initial.textKeyType,
      stackLeak: initial.stackLeak,
      plainKeyLeak: initial.plainKeyLeak,
      cipherLeak: initial.cipherLeak,
    }
    check(initial.title === '设置', `设置页标题不符：${initial.title}`)
    check(initial.hasTextSection === true, '缺少文本接口一节')
    check(initial.hasImageSection === true, '缺少百炼图像一节')
    check(initial.hasDataSection === true, '缺少数据管理一节')
    check(initial.imageModel === 'wan2.7-image', `图像模型不是 wan2.7-image：${initial.imageModel}`)
    check(
      (initial.baseUrlPlaceholder ?? '').startsWith('https://'),
      `Base URL 占位示例不符：${initial.baseUrlPlaceholder}`,
    )
    check(
      (initial.modelPlaceholder ?? '').includes('deepseek-v4'),
      `模型占位示例不符：${initial.modelPlaceholder}`,
    )
    check(
      initial.textKeyPlaceholder === '未配置',
      `空密钥占位不是「未配置」：${initial.textKeyPlaceholder}`,
    )
    check(initial.textKeyType === 'password', `密钥输入框不是 password：${initial.textKeyType}`)
    check(initial.stackLeak === false, '设置页疑似泄露堆栈/路径')
    check(initial.cipherLeak === false, '设置页出现 enc:v1: 密文')

    // 未配置时文本测试连接：后端 E_CONFIG_MISSING，前端列出缺项，不发真实调用。
    await click(cdp, 'settings-text-test')
    await waitFor(
      async () => (await dataState(cdp, 'settings-text-test-result')) === 'missing',
      15000,
      '文本测试缺项提示',
    )
    const missingText = await textOf(cdp, 'settings-text-test-result')
    facts.missing = missingText
    check((missingText ?? '').includes('请先填写'), `缺项提示缺少「请先填写」：${missingText}`)
    check((missingText ?? '').includes('Base URL'), `缺项提示未列出 Base URL：${missingText}`)
    check((missingText ?? '').includes('模型名'), `缺项提示未列出模型名：${missingText}`)
    check((missingText ?? '').includes('文本 API Key'), `缺项提示未列出 API Key：${missingText}`)

    // 表单校验：非 http(s) + 空模型就地报错，不发请求。
    await fillInput(cdp, 'settings-text-base-url', 'ftp://example.com/v1')
    await fillInput(cdp, 'settings-text-model', '')
    await fillInput(cdp, 'settings-text-api-key', FAKE_TEXT_KEY)
    await click(cdp, 'settings-save')
    await waitFor(
      async () =>
        (await textOf(cdp, 'settings-text-base-url-error')) !== null &&
        (await textOf(cdp, 'settings-text-model-error')) !== null,
      5000,
      '就地字段错误',
    )
    const validation = await evaluate(
      cdp,
      `({
        baseUrlError: document.querySelector('[data-testid="settings-text-base-url-error"]')?.innerText ?? null,
        modelError: document.querySelector('[data-testid="settings-text-model-error"]')?.innerText ?? null,
        saveStatus: document.querySelector('[data-testid="settings-save-status"]')?.innerText ?? null,
        stillOnSettings: Boolean(document.querySelector('[data-testid="settings-view"]')),
      })`,
    )
    facts.validation = validation
    check(
      (validation.baseUrlError ?? '').includes('http'),
      `Base URL 校验文案不符：${validation.baseUrlError}`,
    )
    check(
      (validation.modelError ?? '').includes('模型名'),
      `模型名校验文案不符：${validation.modelError}`,
    )
    check(validation.saveStatus === null, '校验失败却出现保存成功提示')
    check(validation.stillOnSettings === true, '校验失败却离开了设置页')

    // 修正后保存：显示「已保存」，密钥只留尾号提示。
    await fillInput(cdp, 'settings-text-base-url', 'http://127.0.0.1:9/v1')
    await fillInput(cdp, 'settings-text-model', 'smoke-model')
    await click(cdp, 'settings-save')
    await waitFor(
      async () => (await textOf(cdp, 'settings-save-status')) === '已保存',
      15000,
      '保存成功提示',
    )
    const afterSave = await evaluate(cdp, SETTINGS_FACTS_EXPRESSION)
    const keyStatus = await textOf(cdp, 'settings-text-key-status')
    facts.afterSave = {
      keyStatus,
      textKeyPlaceholder: afterSave.textKeyPlaceholder,
      textKeyValue: await evaluate(
        cdp,
        `document.querySelector('[data-testid="settings-text-api-key"]')?.value ?? null`,
      ),
      plainKeyLeak: afterSave.plainKeyLeak,
      cipherLeak: afterSave.cipherLeak,
      stackLeak: afterSave.stackLeak,
    }
    check(
      keyStatus?.includes(`已配置（…${FAKE_KEY_TAIL}）`) === true,
      `保存后尾号提示不符：${keyStatus}`,
    )
    check(
      afterSave.textKeyPlaceholder === `已配置（…${FAKE_KEY_TAIL}）`,
      `保存后密钥占位不符：${afterSave.textKeyPlaceholder}`,
    )
    check(facts.afterSave.textKeyValue === '', '保存后密钥输入框未清空')
    check(afterSave.plainKeyLeak === false, '保存后 DOM 出现密钥明文')
    check(afterSave.cipherLeak === false, '保存后 DOM 出现 enc:v1: 密文')

    // 重新进入设置：尾号提示仍在，且仍无明文/密文。
    await click(cdp, 'settings-back')
    await waitForTestId(cdp, 'library-view', '从设置返回书架')
    await click(cdp, 'library-settings')
    await waitForTestId(cdp, 'settings-save', '再次进入设置')
    await waitFor(
      async () => (await textOf(cdp, 'settings-text-key-status')) === `已配置（…${FAKE_KEY_TAIL}）`,
      15000,
      '重新进入后的尾号提示',
    )
    const reentered = await evaluate(cdp, SETTINGS_FACTS_EXPRESSION)
    facts.reentered = {
      keyStatus: await textOf(cdp, 'settings-text-key-status'),
      textKeyPlaceholder: reentered.textKeyPlaceholder,
      plainKeyLeak: reentered.plainKeyLeak,
      cipherLeak: reentered.cipherLeak,
      baseUrlValue: await evaluate(
        cdp,
        `document.querySelector('[data-testid="settings-text-base-url"]')?.value ?? null`,
      ),
      modelValue: await evaluate(
        cdp,
        `document.querySelector('[data-testid="settings-text-model"]')?.value ?? null`,
      ),
    }
    check(reentered.plainKeyLeak === false, '重新进入后 DOM 出现密钥明文')
    check(reentered.cipherLeak === false, '重新进入后 DOM 出现 enc:v1: 密文')
    check(
      facts.reentered.baseUrlValue === 'http://127.0.0.1:9/v1',
      `重新进入后 Base URL 未恢复：${facts.reentered.baseUrlValue}`,
    )
    check(
      facts.reentered.modelValue === 'smoke-model',
      `重新进入后模型名未恢复：${facts.reentered.modelValue}`,
    )

    // 显式清除 → 保存 → 显示未配置。
    await click(cdp, 'settings-text-key-clear')
    await waitFor(
      async () => (await textOf(cdp, 'settings-text-key-status')) === '保存后将清除已保存的密钥',
      5000,
      '清除待保存状态',
    )
    await click(cdp, 'settings-save')
    await waitFor(
      async () =>
        (await textOf(cdp, 'settings-save-status')) === '已保存' &&
        (await textOf(cdp, 'settings-text-key-status')) === '未配置',
      15000,
      '清除后的未配置状态',
    )
    facts.cleared = {
      keyStatus: await textOf(cdp, 'settings-text-key-status'),
      textKeyPlaceholder: await evaluate(
        cdp,
        `document.querySelector('[data-testid="settings-text-api-key"]')?.getAttribute('placeholder') ?? null`,
      ),
    }
    check(
      facts.cleared.textKeyPlaceholder === '未配置',
      `清除后占位不符：${facts.cleared.textKeyPlaceholder}`,
    )

    // 图片测试：先出现应用内花费确认；取消后不发请求（结果保持未测试）。
    await click(cdp, 'settings-image-test')
    await waitForTestId(cdp, 'settings-image-cost-confirm', '图片花费确认层')
    const confirm = await evaluate(
      cdp,
      `({
        text: document.querySelector('[data-testid="settings-image-cost-confirm"]')?.innerText ?? null,
        focused: document.activeElement?.dataset?.testid ?? null,
        imageTestState: document.querySelector('[data-testid="settings-image-test-result"]')?.dataset.state ?? null,
      })`,
    )
    facts.confirm = confirm
    check((confirm.text ?? '').includes('1 张'), `确认层未写明 1 张：${confirm.text}`)
    check((confirm.text ?? '').includes('0.2 元'), `确认层未写明约 0.2 元：${confirm.text}`)
    check((confirm.text ?? '').includes('以控制台计费为准'), `确认层缺少计费说明：${confirm.text}`)
    check(
      confirm.focused === 'settings-image-cost-cancel',
      `确认层默认焦点不在取消：${confirm.focused}`,
    )
    check(confirm.imageTestState === 'idle', '打开确认层就发起了图片测试')

    await click(cdp, 'settings-image-cost-cancel')
    await waitFor(
      () =>
        evaluate(
          cdp,
          `document.querySelector('[data-testid="settings-image-cost-confirm"]') === null`,
        ),
      5000,
      '确认层关闭',
    )
    await new Promise((resolve) => setTimeout(resolve, 600))
    const afterCancel = await evaluate(
      cdp,
      `({
        imageTestState: document.querySelector('[data-testid="settings-image-test-result"]')?.dataset.state ?? null,
        imageTestText: document.querySelector('[data-testid="settings-image-test-result"]')?.innerText ?? null,
        imageTestButton: document.querySelector('[data-testid="settings-image-test"]')?.textContent?.trim() ?? null,
        confirmGone: document.querySelector('[data-testid="settings-image-cost-confirm"]') === null,
      })`,
    )
    facts.afterCancel = afterCancel
    check(afterCancel.confirmGone === true, '取消后确认层仍在')
    check(
      afterCancel.imageTestState === 'idle',
      `取消后图片测试状态不是未测试：${afterCancel.imageTestState}`,
    )
    check(
      afterCancel.imageTestText === '未测试',
      `取消后结果文案不是未测试：${afterCancel.imageTestText}`,
    )
    check(
      afterCancel.imageTestButton === '测试连接',
      `取消后按钮未恢复：${afterCancel.imageTestButton}`,
    )

    // 880×600：设置页无横向溢出。
    await cdp.send('Emulation.setDeviceMetricsOverride', {
      width: 880,
      height: 600,
      deviceScaleFactor: 1,
      mobile: false,
    })
    const layout = await evaluate(
      cdp,
      `(() => {
        const save = document.querySelector('[data-testid="settings-save"]')?.getBoundingClientRect()
        return {
          innerWidth: window.innerWidth,
          innerHeight: window.innerHeight,
          scrollWidth: document.documentElement.scrollWidth,
          horizontalOverflow: document.documentElement.scrollWidth > window.innerWidth + 1,
          saveVisible: save !== undefined && save.width > 0 && save.left >= 0 && save.left < window.innerWidth,
        }
      })()`,
    )
    facts.layout880x600 = layout
    check(
      layout.innerWidth === 880 && layout.innerHeight === 600,
      `视口未生效：${layout.innerWidth}×${layout.innerHeight}`,
    )
    check(layout.horizontalOverflow === false, `880×600 出现横向溢出：${layout.scrollWidth}px`)
    check(layout.saveVisible === true, '880×600 下保存按钮不可见')

    const final = await evaluate(cdp, SETTINGS_FACTS_EXPRESSION)
    check(final.stackLeak === false, '最终设置页疑似泄露堆栈/路径')
    check(final.plainKeyLeak === false, '最终设置页出现密钥明文')
    check(final.cipherLeak === false, '最终设置页出现 enc:v1: 密文')
  } finally {
    cdp?.close()
    started.child.kill('SIGTERM')
    const exit = await waitForExit(started, 15000)
    facts.startupExit = { code: exit.code, signal: exit.signal }
    if (!KEEP) {
      await rm(userDataDir, { recursive: true, force: true })
    }
    if (failures.length > 0 && exit.output.length > 0) {
      console.error('[settings-smoke] 应用输出（截断）：\n' + exit.output)
    }
  }
}

async function main() {
  await probeSettings()

  console.log('\n[settings-smoke] 观察事实：')
  console.log(JSON.stringify(facts, null, 2))

  if (failures.length > 0) {
    console.error('\n[settings-smoke] 失败项：')
    for (const failure of failures) {
      console.error(`- ${failure}`)
    }
    process.exitCode = 1
    return
  }
  console.log('\n[settings-smoke] 通过：两节字段、校验、尾号提示、清除、花费确认取消、880×600 布局')
}

await main()
