// 装配冒烟：真实构建产物 + 临时 userData，验证 preload 白名单形状、
// 渲染进程拿不到 ipcRenderer/require，以及 IPC 错误序列化与 DB 失败退出。
//
// 用法：npm run build && node scripts/assembly-smoke/run.mjs [--keep]
// 依赖 Node 22+ 的全局 fetch/WebSocket 与本地 Electron 二进制。

import { spawn } from 'node:child_process'
import { existsSync } from 'node:fs'
import { mkdir, mkdtemp, readFile, rm, stat } from 'node:fs/promises'
import net from 'node:net'
import os from 'node:os'
import path from 'node:path'
import electronPath from 'electron'

const ROOT = path.resolve(import.meta.dirname, '../..')
const KEEP = process.argv.includes('--keep')

/** 与 spec §6.2 的独立快照，不从源码导入，避免同义反复。 */
const EXPECTED_METHODS = [
  'buildPrintDocument',
  'cancelGeneration',
  'exportLibrary',
  'generate',
  'getSettings',
  'importLibrary',
  'listStories',
  'loadStory',
  'onGenerationEvent',
  'retryGeneration',
  'retryIllustration',
  'runPrint',
  'skipIllustration',
  'testImageConnection',
  'testTextConnection',
  'updateSettings',
].sort()

const failures = []
const facts = {}

function check(condition, message) {
  if (!condition) {
    failures.push(message)
  }
}

function log(message) {
  console.log(`[assembly-smoke] ${message}`)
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

const SMOKE_EXPRESSION = `(async () => {
  const api = window.storiette
  const load = await api.loadStory({ storyId: 'smoke-missing-story' })
  const invalid = await api.generate({ ageBand: '3-4', mode: 'surprise' })
  const unknownKey = await api.updateSettings({ text: { proxy: true } })
  const results = [load, invalid, unknownKey]
  return {
    keys: Object.keys(api).sort(),
    hasIpcRenderer: typeof window.ipcRenderer !== 'undefined',
    hasRequire: typeof window.require !== 'undefined',
    hasProcess: typeof window.process !== 'undefined',
    load,
    invalid,
    unknownKey,
    stackLeak: results.some(
      (result) => !result.ok && Object.prototype.hasOwnProperty.call(result.error, 'stack'),
    ),
  }
})()`

async function probeStartup() {
  const userDataDir = await mkdtemp(path.join(os.tmpdir(), 'storiette-smoke-'))
  const port = await freePort()
  log(`启动构建产物：userData=${userDataDir} CDP=${port}`)

  const started = startElectron(['.', `--remote-debugging-port=${port}`], userDataDir)
  let cdp = null
  try {
    const target = await waitFor(() => fetchPageTarget(port), 30000, '页面调试目标')
    cdp = await connectCdp(target.webSocketDebuggerUrl)
    await cdp.send('Runtime.enable')
    await waitFor(() => evaluate(cdp, 'typeof window.storiette'), 20000, 'window.storiette 注入')

    const observed = await evaluate(cdp, SMOKE_EXPRESSION)
    facts.preloadKeys = observed.keys
    facts.hasIpcRenderer = observed.hasIpcRenderer
    facts.hasRequire = observed.hasRequire
    facts.hasProcess = observed.hasProcess
    facts.ipcErrors = {
      load: observed.load,
      invalid: observed.invalid,
      unknownKey: observed.unknownKey,
    }

    check(
      JSON.stringify(observed.keys) === JSON.stringify(EXPECTED_METHODS),
      `preload 方法清单不符：${JSON.stringify(observed.keys)}`,
    )
    check(observed.hasIpcRenderer === false, '渲染进程能访问 window.ipcRenderer')
    check(observed.hasRequire === false, '渲染进程能访问 window.require')
    check(observed.hasProcess === false, '渲染进程能访问 window.process')
    check(
      observed.load.ok === false && observed.load.error.code === 'E_NOT_FOUND',
      `缺失故事未返回 E_NOT_FOUND：${JSON.stringify(observed.load)}`,
    )
    check(
      observed.invalid.ok === false && observed.invalid.error.code === 'E_INVALID_INPUT',
      `非法年龄带未返回 E_INVALID_INPUT：${JSON.stringify(observed.invalid)}`,
    )
    check(
      observed.unknownKey.ok === false && observed.unknownKey.error.code === 'E_INVALID_INPUT',
      `未知键未返回 E_INVALID_INPUT：${JSON.stringify(observed.unknownKey)}`,
    )
    check(observed.stackLeak === false, '错误载荷携带了 stack')

    const dbStat = await stat(path.join(userDataDir, 'library.db')).catch(() => null)
    check(dbStat !== null && dbStat.isFile(), '临时 userData 未创建 library.db')
    const logPath = path.join(userDataDir, 'logs', 'main.log')
    check(existsSync(logPath), '缺少主进程日志文件')
    facts.userData = {
      libraryDb: dbStat !== null && dbStat.isFile(),
      log: existsSync(logPath),
    }
  } finally {
    cdp?.close()
    started.child.kill('SIGTERM')
    const exit = await waitForExit(started, 15000)
    facts.startupExit = { code: exit.code, signal: exit.signal }
    if (!KEEP) {
      await rm(userDataDir, { recursive: true, force: true })
    }
    if (failures.length > 0 && exit.output.length > 0) {
      console.error('[assembly-smoke] 应用输出（截断）：\n' + exit.output)
    }
  }
}

async function probeDatabaseFailure() {
  const userDataDir = await mkdtemp(path.join(os.tmpdir(), 'storiette-db-failure-'))
  const dbPath = path.join(userDataDir, 'library.db')
  await mkdir(dbPath)
  log(`启动 DB 失败探针：userData=${userDataDir}`)

  const started = startElectron(
    [path.join(ROOT, 'scripts/assembly-smoke/db-failure-main.cjs')],
    userDataDir,
  )
  const exit = await waitForExit(started, 30000)
  const dbStat = await stat(dbPath).catch(() => null)
  facts.dbFailure = {
    exitCode: exit.code,
    dbStillDirectory: dbStat !== null && dbStat.isDirectory(),
  }

  check(exit.code === 1, `DB 失败未以退出码 1 结束（实际 ${exit.code}）`)
  check(dbStat !== null && dbStat.isDirectory(), 'DB 失败后被自动重建/替换，原路径不再是目录')

  if (!KEEP) {
    await rm(userDataDir, { recursive: true, force: true })
  }
  if ((exit.code !== 1 || dbStat === null) && exit.output.length > 0) {
    console.error('[assembly-smoke] DB 失败探针输出（截断）：\n' + exit.output)
  }
}

async function main() {
  await probeStartup()
  await probeDatabaseFailure()

  console.log('\n[assembly-smoke] 观察事实：')
  console.log(JSON.stringify(facts, null, 2))

  if (failures.length > 0) {
    console.error('\n[assembly-smoke] 失败项：')
    for (const failure of failures) {
      console.error(`- ${failure}`)
    }
    process.exitCode = 1
    return
  }
  console.log('\n[assembly-smoke] 通过：preload 白名单、IPC 错误序列化、DB 失败退出')
}

await main()
