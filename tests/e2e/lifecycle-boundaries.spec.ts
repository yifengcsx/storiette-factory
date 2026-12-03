import { spawn } from 'node:child_process'
import { access, mkdir, mkdtemp, readdir, writeFile } from 'node:fs/promises'
import os from 'node:os'
import path from 'node:path'
import {
  ROOT,
  closeHarness,
  configureSettings,
  expect,
  launchHarness,
  listStories,
  readMainLog,
  removeHarnessDir,
  seedStoryViaIpc,
  test,
  waitForMainLogEvent,
} from './fixtures'
import { installDialogStubs, readDialogLog } from './dialog-stubs'
import { readImageFixture } from './image-fixture'

/**
 * 生命周期与数据边界（32 号票、spec D/Further Notes 闸门 4/5）。
 *
 * 单实例用第二个真实 Electron 进程（同 userData）验证：第二进程退出、第一实例
 * 窗口数仍为 1；若平台差异导致聚焦不可断言，只锁定窗口数与进程退出，不伪造绿。
 *
 * 启动清扫与 DB 复核用同一 userData 重启：预置 `tmp/generations` 与孤儿插图
 * 目录，断言被清；有故事行的插图目录保留。DB 失败不重建由 17/26 注入式单测
 * 覆盖，这里只复核正常启动未生成额外库文件、日志无 `app.db.open-failed`。
 *
 * 打印取消：保存框桩返回 canceled 不写文件；`webContents.print` 桩返回
 * `cancelled` 时 UI 不报错。
 */

// Playwright 以 CJS 运行测试文件；electron 包的默认导出是二进制路径。
const ELECTRON_BINARY = require('electron') as unknown as string

async function exists(target: string): Promise<boolean> {
  return access(target).then(
    () => true,
    () => false,
  )
}

test('边界：同 userData 启动第二实例不再开窗并退出', async ({ harness }) => {
  const { app, page } = harness

  const windowCount = async (): Promise<number> =>
    app.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows().length)
  expect(await windowCount()).toBe(1)

  const child = spawn(ELECTRON_BINARY, ['.'], {
    cwd: ROOT,
    env: harness.env,
    stdio: ['ignore', 'pipe', 'pipe'],
  })
  let stderr = ''
  child.stderr?.on('data', (chunk: Buffer) => {
    stderr += chunk.toString('utf8')
  })

  const exit = await new Promise<{ code: number | null; timedOut: boolean }>((resolve) => {
    const timer = setTimeout(() => resolve({ code: null, timedOut: true }), 20_000)
    child.once('exit', (code) => {
      clearTimeout(timer)
      resolve({ code, timedOut: false })
    })
  })

  expect(exit.timedOut, `第二实例未退出：${stderr}`).toBe(false)
  expect(exit.code).toBe(0)
  expect(await windowCount()).toBe(1)
  await expect(page.getByTestId('library-view')).toBeVisible()
})

test('清扫：启动删除 tmp 与孤儿插图目录，DB 未重建', async () => {
  const base = await mkdtemp(path.join(os.tmpdir(), 'storiette-e2e-sweep-'))
  const userDataDir = path.join(base, 'userData')
  const junkDir = path.join(userDataDir, 'tmp', 'generations', 'junk')
  const orphanDir = path.join(userDataDir, 'illustrations', 'orphan')
  await mkdir(junkDir, { recursive: true })
  await mkdir(orphanDir, { recursive: true })
  await writeFile(path.join(junkDir, 'junk.png'), readImageFixture())
  await writeFile(path.join(orphanDir, '0.png'), readImageFixture())

  const harness = await launchHarness({ tmpDir: base, userDataDir })
  try {
    await expect(harness.page.getByTestId('library-view')).toBeVisible()
    await expect.poll(() => exists(junkDir), { timeout: 15_000 }).toBe(false)
    await expect.poll(() => exists(orphanDir), { timeout: 15_000 }).toBe(false)
    // 阳性对照：日志确有清扫事件，排除「没扫所以没删」。
    await waitForMainLogEvent(userDataDir, 'illustration.sweep.done')
    const log = await readMainLog(userDataDir)
    expect(log).not.toContain('app.db.open-failed')

    // DB 复核：只有正常库文件（WAL 模式附带 -wal/-shm），没有备份/新库。
    const dbFiles = (await readdir(userDataDir)).filter((name) => name.startsWith('library.db'))
    expect(dbFiles).toContain('library.db')
    expect(
      dbFiles.every((name) => ['library.db', 'library.db-wal', 'library.db-shm'].includes(name)),
    ).toBe(true)
  } finally {
    await closeHarness(harness)
    await removeHarnessDir(harness)
  }
})

test('清扫：有故事行的插图目录保留，重启后故事仍在', async () => {
  const base = await mkdtemp(path.join(os.tmpdir(), 'storiette-e2e-sweep-'))
  const userDataDir = path.join(base, 'userData')
  const storyDir = path.join(userDataDir, 'illustrations')
  let storyId = ''

  const first = await launchHarness({ tmpDir: base, userDataDir })
  try {
    await configureSettings(first.page, first.stub)
    first.stub.configure({ imagePollPlan: 'all-immediate' })
    const story = await seedStoryViaIpc(first.page)
    storyId = story.id
    expect((await readdir(path.join(storyDir, storyId))).length).toBeGreaterThan(0)
  } finally {
    await closeHarness(first)
  }

  // 重启前预置垃圾目录与孤儿插图目录；故事目录必须保留。
  const junkDir = path.join(userDataDir, 'tmp', 'generations', 'junk')
  const orphanDir = path.join(userDataDir, 'illustrations', 'orphan')
  await mkdir(junkDir, { recursive: true })
  await mkdir(orphanDir, { recursive: true })
  await writeFile(path.join(junkDir, 'junk.png'), readImageFixture())
  await writeFile(path.join(orphanDir, '0.png'), readImageFixture())

  const second = await launchHarness({ tmpDir: base, userDataDir })
  try {
    await expect(second.page.getByTestId('library-view')).toBeVisible()
    await expect.poll(() => exists(junkDir), { timeout: 15_000 }).toBe(false)
    await expect.poll(() => exists(orphanDir), { timeout: 15_000 }).toBe(false)
    expect(await exists(path.join(storyDir, storyId))).toBe(true)
    expect((await readdir(path.join(storyDir, storyId))).length).toBe(2)
    const stories = await listStories(second.page)
    expect(stories.map((story) => story.id)).toContain(storyId)

    await waitForMainLogEvent(userDataDir, 'illustration.sweep.done')
    const log = await readMainLog(userDataDir)
    expect(log).not.toContain('app.db.open-failed')
  } finally {
    await closeHarness(second)
    await removeHarnessDir(second)
  }
})

test('清扫：清扫失败不阻塞启动（tmp/generations 不可读仍进书架）', async () => {
  const base = await mkdtemp(path.join(os.tmpdir(), 'storiette-e2e-sweep-'))
  const userDataDir = path.join(base, 'userData')
  // 让 generations 变成普通文件：readdir 失败，但清扫与启动都应继续。
  await mkdir(path.join(userDataDir, 'tmp'), { recursive: true })
  await writeFile(path.join(userDataDir, 'tmp', 'generations'), 'not-a-directory')
  const orphanDir = path.join(userDataDir, 'illustrations', 'orphan')
  await mkdir(orphanDir, { recursive: true })
  await writeFile(path.join(orphanDir, '0.png'), readImageFixture())

  const harness = await launchHarness({ tmpDir: base, userDataDir })
  try {
    await expect(harness.page.getByTestId('library-view')).toBeVisible()
    // 清扫仍继续处理孤儿目录；错误只写日志。
    await expect.poll(() => exists(orphanDir), { timeout: 15_000 }).toBe(false)
    await waitForMainLogEvent(userDataDir, 'illustration.sweep.temp-scan-failed')
    await waitForMainLogEvent(userDataDir, 'illustration.sweep.done')
  } finally {
    await closeHarness(harness)
    await removeHarnessDir(harness)
  }
})

test('打印取消：PDF 保存框取消不写文件，系统打印取消不报错', async ({ harness }) => {
  const { app, page, stub } = harness
  await configureSettings(page, stub)
  stub.configure({ imagePollPlan: 'all-immediate' })
  await seedStoryViaIpc(page)

  // 经创作台往返触发书架重新拉取（IPC 直建故事不 bump libraryVersion）。
  await page.getByTestId('library-fab').click()
  await expect(page.getByTestId('studio-view')).toBeVisible()
  await page.getByTestId('studio-back').click()
  await expect(page.getByTestId('story-card')).toHaveCount(1)
  await page.getByTestId('story-card').click()
  await expect(page.getByTestId('reader-view')).toBeVisible()
  await expect(page.getByTestId('reader-loading')).toHaveCount(0)

  // 系统打印：把 webContents.print 桩为「用户取消」。
  await app.evaluate(({ BrowserWindow }) => {
    const host = globalThis as unknown as { __e2ePrintCalls?: number }
    host.__e2ePrintCalls = 0
    const window = BrowserWindow.getAllWindows()[0]
    if (window === undefined) {
      throw new Error('主窗口不存在')
    }
    window.webContents.print = ((
      _options: unknown,
      callback: (success: boolean, failureReason: string) => void,
    ) => {
      host.__e2ePrintCalls = (host.__e2ePrintCalls ?? 0) + 1
      callback(false, 'cancelled')
    }) as typeof window.webContents.print
  })

  const dialog = page.getByRole('dialog', { name: '打印' })
  await page.getByTestId('reader-print').click()
  await expect(dialog).toBeVisible()
  await dialog.getByRole('button', { name: '系统打印' }).click()
  await expect(dialog).toBeHidden({ timeout: 30_000 })
  await expect
    .poll(
      () => app.evaluate(() => (globalThis as { __e2ePrintCalls?: number }).__e2ePrintCalls ?? 0),
      { timeout: 15_000 },
    )
    .toBe(1)
  await expect(page.getByTestId('reader-notice')).toHaveCount(0)
  await expect(page.getByTestId('reader-error')).toHaveCount(0)

  // PDF：保存框取消，不写任何 PDF，UI 不报错。
  await installDialogStubs(app, { save: { canceled: true } })
  await page.getByTestId('reader-print').click()
  await expect(dialog).toBeVisible()
  await dialog.getByRole('button', { name: '导出 PDF' }).click()
  await expect(dialog).toBeHidden({ timeout: 30_000 })
  const log = await readDialogLog(app)
  expect(log.save).toHaveLength(1)
  expect(log.save[0]?.title).toBe('导出 PDF')
  await expect(page.getByTestId('reader-notice')).toHaveCount(0)

  const tmpFiles = await readdir(harness.tmpDir)
  expect(tmpFiles.filter((name) => name.toLowerCase().endsWith('.pdf'))).toEqual([])
})
