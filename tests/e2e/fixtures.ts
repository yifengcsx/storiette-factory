import { mkdir, mkdtemp, readFile, readdir, rm } from 'node:fs/promises'
import os from 'node:os'
import path from 'node:path'
import { _electron as electron, test as base, expect } from '@playwright/test'
import type { ElectronApplication, Page } from '@playwright/test'
import { startStubServer, type StubServer, type StubOptions } from './stub-server'
import type { StorySummary } from '../../src/core/contracts/types'

/**
 * E2E 启动夹具（31 号票）。
 *
 * 每个用例独立 app 实例与独立临时 userData；`STORIETTE_E2E=1` 打开 26 号票
 * 登记的测试钩子（userData 与图像 Base URL），`HOME` / `XDG_CONFIG_HOME` /
 * `APPDATA` 一并指向临时目录，隔离 Chromium 缓存，绝不污染开发者真实故事库。
 *
 * 失败时保留临时目录并打印路径（trace/screenshot 由 Playwright 写到
 * `tmp/e2e-artifacts`）；通过后删除临时目录。
 */

/** Playwright 从仓库根启动，cwd 即项目根（构建产物 `out/` 也在其下）。 */
export const ROOT = process.cwd()

export const FAKE_TEXT_API_KEY = 'sk-e2e-text-000000000001'
export const FAKE_IMAGE_API_KEY = 'sk-e2e-image-000000000002'
export const E2E_TEXT_MODEL = 'e2e-model'

export interface Harness {
  app: ElectronApplication
  page: Page
  stub: StubServer
  /** 每个用例独立的顶层临时目录；失败时保留。 */
  tmpDir: string
  userDataDir: string
  /** Chromium 与 HOME 隔离目录（第二个实例/同 userData 重启时复用）。 */
  homeDir: string
  xdgDir: string
  appDataDir: string
  /** 启动时使用的环境变量快照（单实例测试用它 spawn 第二个进程）。 */
  env: Record<string, string>
}

export interface LaunchOptions {
  stub?: StubOptions
  /** 复用已有临时根目录（启动清扫/同 userData 重启）；省略时新建。 */
  tmpDir?: string
  /** 复用已有 userData（启动清扫/单实例）；省略时用 `<tmpDir>/userData`。 */
  userDataDir?: string
}

export const test = base.extend<{ harness: Harness }>({
  harness: async ({}, use, testInfo) => {
    const harness = await launchHarness()
    try {
      await use(harness)
    } finally {
      const failed = testInfo.status !== testInfo.expectedStatus
      await stopTrace(harness, failed)
      await closeHarness(harness)
      if (failed) {
        await harness.page
          .screenshot({ path: path.join(harness.tmpDir, 'failure.png') })
          .catch(() => {})
        console.log(`[e2e] 失败现场保留：${harness.tmpDir}`)
        console.log(`[e2e] stub 请求摘要：${JSON.stringify(stubSummary(harness.stub))}`)
      } else {
        await removeHarnessDir(harness)
      }
    }
  },
})

/** 失败时把 Electron 的 context trace 与截图留在临时目录，便于诊断。 */
async function stopTrace(harness: Harness, failed: boolean): Promise<void> {
  const context = harness.app.context()
  if (failed) {
    await context.tracing.stop({ path: path.join(harness.tmpDir, 'trace.zip') }).catch(() => {})
    return
  }
  await context.tracing.stop().catch(() => {})
}

/** 只含方法/路径/计数，不含 Authorization 或请求体，避免日志带出假密钥。 */
function stubSummary(stub: StubServer): Record<string, unknown> {
  return {
    requests: stub.requests.map((request) => `${request.method} ${request.path}`),
    textRequests: stub.textRequests.map((request) => ({
      model: request.model,
      isStoryRequest: request.isStoryRequest,
      userMessageLength: request.userMessage.length,
    })),
    imageSubmits: stub.imageSubmits.map((submit) => ({
      taskId: submit.taskId,
      size: submit.size,
    })),
    taskPolls: stub.taskPolls,
    imageDownloads: stub.imageDownloads,
  }
}

export { expect }

/**
 * 启动一个独立 app 实例（可复用已有 userData）。
 *
 * 供「第二个 profile 导入」「同 userData 重启做启动清扫」「单实例第二进程」
 * 等需要手动管理生命周期的用例使用；测试夹具与手动用例共用同一实现。
 */
export async function launchHarness(options: LaunchOptions = {}): Promise<Harness> {
  const tmpDir = options.tmpDir ?? (await mkdtemp(path.join(os.tmpdir(), 'storiette-e2e-')))
  const userDataDir = options.userDataDir ?? path.join(tmpDir, 'userData')
  const homeDir = path.join(tmpDir, 'home')
  const xdgDir = path.join(tmpDir, 'xdg')
  const appDataDir = path.join(tmpDir, 'appdata')
  await Promise.all([
    mkdir(userDataDir, { recursive: true }),
    mkdir(homeDir, { recursive: true }),
    mkdir(xdgDir, { recursive: true }),
    mkdir(appDataDir, { recursive: true }),
  ])

  const stub = await startStubServer(options.stub)
  const env = {
    ...cleanEnv(process.env),
    STORIETTE_E2E: '1',
    STORIETTE_USER_DATA_DIR: userDataDir,
    STORIETTE_IMAGE_BASE_URL: stub.imageBaseUrl,
    HOME: homeDir,
    XDG_CONFIG_HOME: xdgDir,
    APPDATA: appDataDir,
    ELECTRON_DISABLE_SECURITY_WARNINGS: 'true',
  }
  const app = await electron.launch({
    args: ['.'],
    cwd: ROOT,
    timeout: 30_000,
    env,
  })

  const page = await app.firstWindow({ timeout: 30_000 })
  await page.waitForFunction(
    () => typeof (window as unknown as StorietteWindow).storiette === 'object',
  )
  await app.context().tracing.start({ screenshots: true, snapshots: true, sources: true })

  return { app, page, stub, tmpDir, userDataDir, homeDir, xdgDir, appDataDir, env }
}

/** 关闭 app 与 stub；不删除临时目录（同 userData 重启要复用）。 */
export async function closeHarness(harness: Harness): Promise<void> {
  await harness.app
    .context()
    .tracing.stop()
    .catch(() => {})
  await harness.app.close().catch(() => {})
  await harness.stub.close().catch(() => {})
}

/** 删除该 harness 的临时根目录。 */
export async function removeHarnessDir(harness: Harness): Promise<void> {
  await rm(harness.tmpDir, { recursive: true, force: true })
}

/** 只保留字符串值，避免把 undefined 传给 Electron（env 必须是 string map）。 */
function cleanEnv(env: NodeJS.ProcessEnv): Record<string, string> {
  const result: Record<string, string> = {}
  for (const [key, value] of Object.entries(env)) {
    if (typeof value === 'string') {
      result[key] = value
    }
  }
  return result
}

interface StorietteWindow {
  storiette: StorietteApiLike
}

interface IpcResultLike<T> {
  ok: boolean
  data?: T
  error?: { code?: string; message?: string }
}

interface StorietteApiLike {
  generate(input: {
    ageBand: string
    mode: string
  }): Promise<IpcResultLike<{ generationId: string }>>
  updateSettings(patch: unknown): Promise<IpcResultLike<unknown>>
  getSettings(): Promise<IpcResultLike<unknown>>
  listStories(input: unknown): Promise<IpcResultLike<StorySummary[]>>
  loadStory(input: { storyId: string }): Promise<IpcResultLike<unknown>>
  onGenerationEvent(listener: (event: E2eGenerationEvent) => void): () => void
}

interface E2eGenerationEvent {
  type: string
  generationId: string
  story?: StorySummary
  stage?: string
}

/** 通过公开的 `window.storiette` 写入 stub 配置（setup，不是被测行为）。 */
export async function configureSettings(page: Page, stub: StubServer): Promise<void> {
  const result = await page.evaluate(
    async (values) => {
      const api = (window as unknown as StorietteWindow).storiette
      const updated = await api.updateSettings({
        text: { baseUrl: values.textBaseUrl, model: values.model, apiKey: values.textApiKey },
        image: { apiKey: values.imageApiKey },
      })
      return updated.ok ? null : (updated.error?.code ?? 'unknown')
    },
    {
      textBaseUrl: stub.textBaseUrl,
      model: E2E_TEXT_MODEL,
      textApiKey: FAKE_TEXT_API_KEY,
      imageApiKey: FAKE_IMAGE_API_KEY,
    },
  )
  if (result !== null) {
    throw new Error(`写入 stub 设置失败：${result}`)
  }
}

/**
 * 用公开 IPC 直接生成一篇故事（setup）：不经过创作台 UI，供阅读器/书架/
 * 打印等路径准备数据。错误码、事件与真实 UI 生成完全同源。
 */
export async function seedStoryViaIpc(page: Page): Promise<StorySummary> {
  const story = await page.evaluate(async () => {
    const api = (window as unknown as StorietteWindow).storiette
    const events: E2eGenerationEvent[] = []
    const unsubscribe = api.onGenerationEvent((event) => events.push(event))
    try {
      const result = await api.generate({ ageBand: '6-7', mode: 'surprise' })
      if (!result.ok || result.data === undefined) {
        throw new Error(`generate 失败：${result.error?.code ?? 'unknown'}`)
      }
      const generationId = result.data.generationId
      const deadline = Date.now() + 45_000
      while (Date.now() < deadline) {
        const terminal = events.find(
          (event) =>
            event.generationId === generationId &&
            (event.type === 'done' || event.type === 'failed' || event.type === 'cancelled'),
        )
        if (terminal?.type === 'done' && terminal.story !== undefined) {
          return terminal.story
        }
        if (terminal !== undefined) {
          throw new Error(`generate 终止于 ${terminal.type}/${terminal.stage ?? ''}`)
        }
        await new Promise((resolve) => setTimeout(resolve, 25))
      }
      throw new Error('generate 超时')
    } finally {
      unsubscribe()
    }
  })
  return story as StorySummary
}

export interface ReaderSettingsSnapshot {
  fontSize: string
  nightMode: boolean
  pinyinVisible: boolean
}

/** 读取设置视图里的 reader 段（用于断言偏好已落库）。 */
export async function getReaderSettings(page: Page): Promise<ReaderSettingsSnapshot> {
  const reader = await page.evaluate(async () => {
    const api = (window as unknown as StorietteWindow).storiette
    const result = await api.getSettings()
    if (!result.ok || result.data === undefined) {
      throw new Error(`settings:get 失败：${result.error?.code ?? 'unknown'}`)
    }
    return (result.data as { reader: ReaderSettingsSnapshot }).reader
  })
  return reader
}

/** 在应用内读故事库（setup/断言共用）；返回当前筛选下的故事摘要。 */
export async function listStories(page: Page, tag?: string): Promise<StorySummary[]> {
  const stories = await page.evaluate(
    async (input) => {
      const api = (window as unknown as StorietteWindow).storiette
      const result = await api.listStories(input)
      if (!result.ok || result.data === undefined) {
        throw new Error(`story:list 失败：${result.error?.code ?? 'unknown'}`)
      }
      return result.data
    },
    tag === undefined ? {} : { tag },
  )
  return stories as StorySummary[]
}

export interface SettingsViewLike {
  text: {
    baseUrl: string
    model: string
    key: { configured: boolean; hint: string; warning?: string }
  }
  image: { model: string; key: { configured: boolean; hint: string; warning?: string } }
  reader: { fontSize: string; nightMode: boolean; pinyinVisible: boolean }
  secretStorage: string
}

/** 读取完整设置视图（导入不触碰设置/密钥的对照）。 */
export async function getSettingsView(page: Page): Promise<SettingsViewLike> {
  return page.evaluate(async () => {
    const api = (window as unknown as StorietteWindow).storiette
    const result = await api.getSettings()
    if (!result.ok || result.data === undefined) {
      throw new Error(`settings:get 失败：${result.error?.code ?? 'unknown'}`)
    }
    return result.data
  }) as Promise<SettingsViewLike>
}

export interface SettingsUpdateAttempt {
  ok: boolean
  code?: string
}

/** 直接尝试 `settings:update`（断言非法补丁被拒绝；不关心返回视图）。 */
export async function tryUpdateSettings(
  page: Page,
  patch: unknown,
): Promise<SettingsUpdateAttempt> {
  return page.evaluate(async (payload) => {
    const api = (window as unknown as StorietteWindow).storiette
    const result = await api.updateSettings(payload)
    return result.ok
      ? { ok: true }
      : { ok: false, ...(result.error?.code === undefined ? {} : { code: result.error.code }) }
  }, patch)
}

/** `<userData>/logs/main.log`（生产文件名，见 main/logging/file-logger）。 */
export function mainLogPath(userDataDir: string): string {
  return path.join(userDataDir, 'logs', 'main.log')
}

export async function readMainLog(userDataDir: string): Promise<string> {
  return readFile(mainLogPath(userDataDir), 'utf8').catch(() => '')
}

/**
 * 轮询等待日志出现某事件：日志写入是同步的，但事件发生在 UI/IPC 之后；
 * 不固定 sleep，用条件轮询证明日志确实写入（阳性对照）。
 */
export async function waitForMainLogEvent(userDataDir: string, event: string): Promise<void> {
  await expect
    .poll(async () => (await readMainLog(userDataDir)).includes(event), { timeout: 15_000 })
    .toBe(true)
}

/** 递归统计目录下的文件数；目录不存在返回 0（取消后临时目录可能被整删）。 */
export async function countFiles(dir: string): Promise<number> {
  const entries = await readdir(dir, { withFileTypes: true }).catch(() => [])
  let total = 0
  for (const entry of entries) {
    if (entry.isDirectory()) {
      total += await countFiles(path.join(dir, entry.name))
    } else {
      total += 1
    }
  }
  return total
}

export interface UiRecord {
  kind: 'phase' | 'slots'
  value: string | string[]
  at: number
}

/**
 * 在页面里装一个 DOM 记录器：记录创作台阶段文案与插图槽位状态的变化。
 *
 * 自检阶段在管线里是同步完成的，`正在自检…` 可能只存在一帧；用
 * MutationObserver 记录真实 DOM 提交，比轮询更不容易漏掉。
 */
export async function installUiRecorder(page: Page): Promise<void> {
  await page.evaluate(() => {
    const host = window as unknown as {
      __e2eRecorder?: { records: UiRecord[]; stop: () => void }
    }
    if (host.__e2eRecorder !== undefined) {
      return
    }
    const records: UiRecord[] = []
    let lastPhase: string | null = null
    let lastSlots = ''
    const snapshot = (): void => {
      const phaseElement = document.querySelector('[data-testid="studio-phase"]')
      const phase = phaseElement?.textContent?.trim() ?? null
      if (phase !== null && phase !== lastPhase) {
        lastPhase = phase
        records.push({ kind: 'phase', value: phase, at: performance.now() })
      }
      const slotElements = Array.from(
        document.querySelectorAll<HTMLElement>('[data-testid="illustration-slot"]'),
      )
      if (slotElements.length > 0) {
        const slots = slotElements.map(
          (element) => `${element.dataset.scene ?? '?'}:${element.dataset.status ?? '?'}`,
        )
        const key = slots.join(',')
        if (key !== lastSlots) {
          lastSlots = key
          records.push({ kind: 'slots', value: slots, at: performance.now() })
        }
      }
    }
    const observer = new MutationObserver(snapshot)
    observer.observe(document.body, {
      subtree: true,
      childList: true,
      characterData: true,
      attributes: true,
      attributeFilter: ['data-status'],
    })
    snapshot()
    host.__e2eRecorder = { records, stop: () => observer.disconnect() }
  })
}

export async function readUiRecords(page: Page): Promise<UiRecord[]> {
  return page.evaluate(
    () =>
      (window as unknown as { __e2eRecorder?: { records: UiRecord[] } }).__e2eRecorder?.records ??
      [],
  )
}

/** 记录器里的阶段文案序列（去重、保持顺序）。 */
export function recordedPhases(records: readonly UiRecord[]): string[] {
  return records.filter((record) => record.kind === 'phase').map((record) => String(record.value))
}

/** 记录器里的槽位快照序列（每项是 `scene:status` 列表）。 */
export function recordedSlotSnapshots(records: readonly UiRecord[]): string[][] {
  return records
    .filter((record) => record.kind === 'slots')
    .map((record) => (Array.isArray(record.value) ? record.value : []))
}
