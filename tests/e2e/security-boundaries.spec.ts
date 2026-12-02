import { randomUUID } from 'node:crypto'
import {
  configureSettings,
  expect,
  getSettingsView,
  listStories,
  mainLogPath,
  readMainLog,
  seedStoryViaIpc,
  test,
  waitForMainLogEvent,
} from './fixtures'
import { backToLibrary, exportLibrary, exportPathIn, openSettings } from './archive'
import { entriesContain, readManifestEntry, readZipEntries } from './zip'

/**
 * 安全/数据边界（32 号票、spec E/I、Further Notes 闸门 4/5）。
 *
 * 密钥零泄露用唯一 canary：走设置保存、文本测试连接（成功与失败）、真实生成
 * 与导出，再 grep 日志、导出包全部条目与界面错误；同时用日志事件名做阳性对照，
 * 证明日志确实写入而不是「没写所以没命中」。
 *
 * 图片协议用 main 的 `net.fetch` 断言状态码（合法 200，越界/缺失 404），再用
 * 渲染进程的 `<img>` 验证可加载/失败；渲染层任何数据都不含绝对路径。
 */

const LEAK_PATTERNS = ['Authorization', 'enc:v1:'] as const

function assertNoLeaks(text: string, canary: string, where: string): void {
  expect(text.includes(canary), `${where} 不应包含假 key`).toBe(false)
  for (const pattern of LEAK_PATTERNS) {
    expect(text.includes(pattern), `${where} 不应包含 ${pattern}`).toBe(false)
  }
}

interface ProtocolFetchResult {
  status: number
  contentType: string | null
  bytes: number
}

/** 在 main 进程用 `net.fetch` 访问自定义协议（走真实 protocol.handle）。 */
async function fetchProtocol(
  app: import('@playwright/test').ElectronApplication,
  url: string,
): Promise<ProtocolFetchResult> {
  return app.evaluate(async ({ net }, target) => {
    try {
      const response = await net.fetch(target)
      const bytes = (await response.arrayBuffer()).byteLength
      return {
        status: response.status,
        contentType: response.headers.get('content-type'),
        bytes,
      }
    } catch {
      // 畸形 URL 在发起请求前就被拒绝，与 404 同属「越界失败」。
      return { status: 0, contentType: null, bytes: 0 }
    }
  }, url)
}

test('安全：假 key 经设置/生成/导出零泄露，日志阳性对照', async ({ harness }) => {
  const { app, page, stub, userDataDir } = harness
  const canary = `sk-test-canary-${randomUUID()}`

  // 假 key 同时用于文本与图像，经设置页保存（真实 safeStorage 加密落盘）。
  await openSettings(page)
  await page.getByTestId('settings-text-base-url').fill(stub.textBaseUrl)
  await page.getByTestId('settings-text-model').fill('canary-model')
  await page.getByTestId('settings-text-api-key').fill(canary)
  await page.getByTestId('settings-image-api-key').fill(canary)
  await page.getByTestId('settings-save').click()
  await expect(page.getByTestId('settings-save-status')).toHaveText('已保存')

  // 视图只暴露尾号；完整 key 不在设置视图 JSON 里。
  const view = await getSettingsView(page)
  expect(view.text.key).toMatchObject({ configured: true, hint: `…${canary.slice(-4)}` })
  expect(view.image.key).toMatchObject({ configured: true, hint: `…${canary.slice(-4)}` })
  expect(JSON.stringify(view)).not.toContain(canary)

  // 文本测试连接成功（阳性对照事件 settings.testText）。
  await page.getByTestId('settings-text-test').click()
  const testResult = page.getByTestId('settings-text-test-result')
  await expect(testResult).toHaveAttribute('data-state', 'success', { timeout: 30_000 })

  // 失败提示同样零泄露：stub 让测试连接返回 500。
  stub.configure({ testTextStatus: 500 })
  await page.getByTestId('settings-text-test').click()
  await expect(testResult).toHaveAttribute('data-state', 'failure', { timeout: 30_000 })
  const failureText = (await testResult.textContent()) ?? ''
  expect(failureText.length).toBeGreaterThan(0)
  assertNoLeaks(failureText, canary, '错误提示')
  stub.configure({ testTextStatus: 200 })

  // 真实生成走文本与图像客户端（Authorization 带 canary），再导出整库。
  await backToLibrary(page)
  stub.configure({ imagePollPlan: 'all-immediate' })
  const story = await seedStoryViaIpc(page)
  await openSettings(page)
  const exportPath = exportPathIn(harness.tmpDir, 'canary-export.zip')
  await exportLibrary(app, page, exportPath)

  // 阳性对照：日志确实写入本次事件，排除「文件不存在所以零命中」。
  await expect.poll(() => readMainLog(userDataDir), { timeout: 15_000 }).not.toBe('')
  for (const event of ['settings.testText', 'story.text.started', 'image.submit', 'story.done']) {
    await waitForMainLogEvent(userDataDir, event)
  }
  const log = await readMainLog(userDataDir)
  expect(log).toContain('settings.testText')
  assertNoLeaks(log, canary, `日志 ${mainLogPath(userDataDir)}`)

  // 导出包：manifest 存在且含故事；所有条目（含二进制）零命中。
  const entries = await readZipEntries(exportPath)
  const manifest = await readManifestEntry(entries)
  expect(manifest).not.toBeNull()
  const manifestText = manifest?.toString('utf8') ?? ''
  expect(manifestText).toContain(story.title)
  assertNoLeaks(manifestText, canary, '导出 manifest')
  for (const pattern of [canary, ...LEAK_PATTERNS]) {
    expect(entriesContain(entries, pattern), `导出包不应包含 ${pattern}`).toEqual([])
  }

  // 界面与 DOM 也不回显完整 key。
  const bodyText = await page.locator('body').innerText()
  assertNoLeaks(bodyText, canary, '设置页正文')
})

test('边界：图片协议合法封面可加载、越界与缺失 404、渲染层无绝对路径', async ({ harness }) => {
  const { app, page, stub } = harness
  await configureSettings(page, stub)
  stub.configure({ imagePollPlan: 'all-immediate' })
  const story = await seedStoryViaIpc(page)

  const stories = await listStories(page)
  const coverUrl = stories[0]?.coverUrl ?? ''
  expect(coverUrl.startsWith('storiette-image://')).toBe(true)

  // 合法封面：main 侧 net.fetch 走真实协议 → 200 PNG；渲染层 <img> 可加载。
  const ok = await fetchProtocol(app, coverUrl)
  expect(ok.status).toBe(200)
  expect(ok.contentType).toBe('image/png')
  expect(ok.bytes).toBeGreaterThan(0)

  const rendererLoad = await page.evaluate(async (url) => {
    return new Promise<{ loaded: boolean; width: number }>((resolve) => {
      const image = new Image()
      const timer = setTimeout(() => resolve({ loaded: false, width: 0 }), 5_000)
      image.onload = () => {
        clearTimeout(timer)
        resolve({ loaded: true, width: image.naturalWidth })
      }
      image.onerror = () => {
        clearTimeout(timer)
        resolve({ loaded: false, width: 0 })
      }
      image.src = url
    })
  }, coverUrl)
  expect(rendererLoad.loaded).toBe(true)
  expect(rendererLoad.width).toBeGreaterThan(0)

  // 越界/缺失：全部 404（或 URL 在请求前被拒绝，status 0），绝不 200。
  const storyId = story.id
  const malicious = [
    'storiette-image://../library.db',
    'storiette-image://%2e%2e/library.db',
    'storiette-image:///etc/passwd',
    `storiette-image://${storyId}/../library.db`,
    `storiette-image://${storyId}/%2e%2e%2f%2e%2e%2flibrary.db`,
    `storiette-image://${storyId}/missing.png`,
  ]
  for (const url of malicious) {
    const result = await fetchProtocol(app, url)
    expect(result.status, `${url} 必须被拒绝`).not.toBe(200)
    expect([0, 404]).toContain(result.status)
  }

  // 渲染层同样失败（img onerror），合法封面则通过。
  const rendererFailures = await page.evaluate(async (urls) => {
    const outcomes: boolean[] = []
    for (const url of urls) {
      outcomes.push(
        await new Promise<boolean>((resolve) => {
          const image = new Image()
          const timer = setTimeout(() => resolve(false), 5_000)
          image.onload = () => {
            clearTimeout(timer)
            resolve(false)
          }
          image.onerror = () => {
            clearTimeout(timer)
            resolve(true)
          }
          image.src = url
        }),
      )
    }
    return outcomes
  }, malicious)
  expect(rendererFailures.every((failed) => failed)).toBe(true)

  // 渲染进程数据无绝对路径：DOM、列表摘要与故事详情都不含 userData 路径。
  const dom = await page.evaluate(() => document.documentElement.outerHTML)
  const summaries = JSON.stringify(await listStories(page))
  const detail = await page.evaluate(async (storyIdValue) => {
    const api = (
      window as unknown as {
        storiette: {
          loadStory(input: { storyId: string }): Promise<{ ok: boolean; data?: unknown }>
        }
      }
    ).storiette
    const result = await api.loadStory({ storyId: storyIdValue })
    return JSON.stringify(result.data ?? {})
  }, storyId)
  for (const [where, text] of [
    ['DOM', dom],
    ['story:list', summaries],
    ['story:load', detail],
  ] as const) {
    expect(text.includes(harness.userDataDir), `${where} 不应包含绝对路径`).toBe(false)
    expect(text.includes('/Users/')).toBe(false)
    expect(text.includes('file://')).toBe(false)
  }

  // 页面中的图片地址只有自定义协议，不含文件系统路径。
  const imageSources = await page
    .locator('img')
    .evaluateAll((images) => images.map((image) => image.getAttribute('src') ?? ''))
  for (const source of imageSources) {
    expect(source === '' || source.startsWith('storiette-image://')).toBe(true)
  }
})

test('边界：sandbox/contextIsolation/nodeIntegration 生效，渲染层无 Node 能力', async ({
  harness,
}) => {
  const { app, page } = harness

  const prefs = await app.evaluate(({ BrowserWindow }) => {
    const window = BrowserWindow.getAllWindows()[0]
    if (window === undefined) {
      throw new Error('主窗口不存在')
    }
    const preferences = window.webContents.getLastWebPreferences()
    return {
      sandbox: preferences?.sandbox,
      contextIsolation: preferences?.contextIsolation,
      nodeIntegration: preferences?.nodeIntegration,
    }
  })
  expect(prefs).toEqual({ sandbox: true, contextIsolation: true, nodeIntegration: false })

  const globals = await page.evaluate(() => {
    const host = window as unknown as Record<string, unknown>
    return {
      require: typeof host['require'],
      ipcRenderer: typeof host['ipcRenderer'],
      process: typeof host['process'],
      storiette: typeof (host['storiette'] as Record<string, unknown> | undefined),
    }
  })
  expect(globals.require).toBe('undefined')
  expect(globals.ipcRenderer).toBe('undefined')
  expect(globals.process).toBe('undefined')
  expect(globals.storiette).toBe('object')
})
