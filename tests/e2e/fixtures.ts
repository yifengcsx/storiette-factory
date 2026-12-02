import { mkdir, mkdtemp, rm } from 'node:fs/promises'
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
}

export interface LaunchOptions {
  stub?: StubOptions
}

export const test = base.extend<{ harness: Harness }>({
  harness: async ({}, use, testInfo) => {
    const harness = await launchHarness()
    try {
      await use(harness)
    } finally {
      const failed = testInfo.status !== testInfo.expectedStatus
      await stopTrace(harness, failed)
      await harness.app.close().catch(() => {})
      await harness.stub.close().catch(() => {})
      if (failed) {
        await harness.page
          .screenshot({ path: path.join(harness.tmpDir, 'failure.png') })
          .catch(() => {})
        console.log(`[e2e] 失败现场保留：${harness.tmpDir}`)
        console.log(`[e2e] stub 请求摘要：${JSON.stringify(stubSummary(harness.stub))}`)
      } else {
        await rm(harness.tmpDir, { recursive: true, force: true })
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

async function launchHarness(options: LaunchOptions = {}): Promise<Harness> {
  const tmpDir = await mkdtemp(path.join(os.tmpdir(), 'storiette-e2e-'))
  const userDataDir = path.join(tmpDir, 'userData')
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
  const app = await electron.launch({
    args: ['.'],
    cwd: ROOT,
    timeout: 30_000,
    env: {
      ...cleanEnv(process.env),
      STORIETTE_E2E: '1',
      STORIETTE_USER_DATA_DIR: userDataDir,
      STORIETTE_IMAGE_BASE_URL: stub.imageBaseUrl,
      HOME: homeDir,
      XDG_CONFIG_HOME: xdgDir,
      APPDATA: appDataDir,
      ELECTRON_DISABLE_SECURITY_WARNINGS: 'true',
    },
  })

  const page = await app.firstWindow({ timeout: 30_000 })
  await page.waitForFunction(
    () => typeof (window as unknown as StorietteWindow).storiette === 'object',
  )
  await app.context().tracing.start({ screenshots: true, snapshots: true, sources: true })

  return { app, page, stub, tmpDir, userDataDir }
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
