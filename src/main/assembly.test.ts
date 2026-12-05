import { mkdir, mkdtemp, rm, stat } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { openDatabaseOrExit, resolveTestHooks } from './assembly'
import {
  createBeforeQuitHandler,
  createGenerationTracker,
  createMainTextClients,
  scheduleSweepAfterShow,
  TEST_TEXT_TIMEOUT_MS,
} from './assembly'
import { DEFAULT_TEXT_TIMEOUT_MS } from './ai/text-client'
import type { TextClientOptions } from './ai/text-client'
import type { TextClient } from '@core/contracts/ports'
import type { GenerationEvent } from '@core/contracts/types'

const tempRoots: string[] = []

async function makeTempRoot(): Promise<string> {
  const root = await mkdtemp(join(tmpdir(), 'storiette-assembly-'))
  tempRoots.push(root)
  return root
}

afterEach(async () => {
  await Promise.all(tempRoots.splice(0).map((root) => rm(root, { recursive: true, force: true })))
})

function makeLogger() {
  return { debug: vi.fn(), info: vi.fn(), warn: vi.fn(), error: vi.fn() }
}

function makeEventSource() {
  let listener: ((event: GenerationEvent) => void) | null = null
  const unsubscribe = vi.fn(() => {
    listener = null
  })
  return {
    source: {
      subscribe: (next: (event: GenerationEvent) => void) => {
        listener = next
        return unsubscribe
      },
    },
    emit: (event: GenerationEvent) => listener?.(event),
    unsubscribe,
  }
}

function makeBeforeQuit(cancel: (generationId: string) => Promise<void>, timeoutMs = 50) {
  const tracker = { activeGenerationId: () => 'gen-1' as string | null }
  const quit = vi.fn()
  const logger = makeLogger()
  const handler = createBeforeQuitHandler({ tracker, cancel, quit, logger, timeoutMs })
  return { handler, quit, logger }
}

function deferred() {
  let resolve!: () => void
  let reject!: (error: unknown) => void
  const promise = new Promise<void>((nextResolve, nextReject) => {
    resolve = nextResolve
    reject = nextReject
  })
  return { promise, resolve, reject }
}

describe('STORIETTE_E2E 测试钩子', () => {
  it('生产默认不读取任何测试 env（即使变量存在）', () => {
    expect(
      resolveTestHooks({
        STORIETTE_USER_DATA_DIR: '/tmp/evil-user-data',
        STORIETTE_IMAGE_BASE_URL: 'http://127.0.0.1:9999',
      }),
    ).toEqual({ userDataDir: null, imageBaseUrl: null })
  })

  it('STORIETTE_E2E 不是 "1" 时同样不生效', () => {
    for (const value of ['0', 'true', '', undefined]) {
      expect(
        resolveTestHooks({
          STORIETTE_E2E: value,
          STORIETTE_USER_DATA_DIR: '/tmp/user-data',
          STORIETTE_IMAGE_BASE_URL: 'http://127.0.0.1:9999',
        }),
      ).toEqual({ userDataDir: null, imageBaseUrl: null })
    }
  })

  it('STORIETTE_E2E=1 时读取 userData 与图像 Base URL', () => {
    expect(
      resolveTestHooks({
        STORIETTE_E2E: '1',
        STORIETTE_USER_DATA_DIR: '/tmp/user-data',
        STORIETTE_IMAGE_BASE_URL: 'http://127.0.0.1:9999',
      }),
    ).toEqual({ userDataDir: '/tmp/user-data', imageBaseUrl: 'http://127.0.0.1:9999' })
  })

  it('空白测试值视为未设置', () => {
    expect(
      resolveTestHooks({
        STORIETTE_E2E: '1',
        STORIETTE_USER_DATA_DIR: '   ',
        STORIETTE_IMAGE_BASE_URL: '',
      }),
    ).toEqual({ userDataDir: null, imageBaseUrl: null })
  })
})

describe('生成会话跟踪', () => {
  it('state/illustration 建立活动会话，done/cancelled 清除', () => {
    const { source, emit } = makeEventSource()
    const tracker = createGenerationTracker(source)

    expect(tracker.activeGenerationId()).toBeNull()

    emit({ type: 'state', generationId: 'gen-1', phase: 'generating' })
    expect(tracker.activeGenerationId()).toBe('gen-1')

    emit({
      type: 'illustration',
      generationId: 'gen-1',
      sceneIndex: 0,
      status: 'ready',
      attempt: 1,
    })
    expect(tracker.activeGenerationId()).toBe('gen-1')

    emit({
      type: 'done',
      generationId: 'gen-1',
      story: {
        id: 'gen-1',
        title: '月亮',
        mainTag: '勇气',
        subTags: [],
        wordCount: 380,
        createdAt: '2026-12-02T00:00:00.000Z',
        coverUrl: '',
      },
    })
    expect(tracker.activeGenerationId()).toBeNull()
  })

  it('失败会话仍视为非终态（保留到退出/取消清理），历史事件不会误清新会话', () => {
    const { source, emit } = makeEventSource()
    const tracker = createGenerationTracker(source)

    emit({ type: 'state', generationId: 'gen-1', phase: 'validating' })
    emit({
      type: 'failed',
      generationId: 'gen-1',
      stage: 'text',
      reason: 'network',
      elapsedMs: 1_000,
      error: { code: 'E_TEXT_API', message: '网络错误' },
      canRetry: true,
    })
    expect(tracker.activeGenerationId()).toBe('gen-1')

    emit({ type: 'state', generationId: 'gen-2', phase: 'generating' })
    emit({ type: 'cancelled', generationId: 'gen-1' })
    expect(tracker.activeGenerationId()).toBe('gen-2')
  })

  it('dispose 退订事件源', () => {
    const { source, unsubscribe } = makeEventSource()
    const tracker = createGenerationTracker(source)
    tracker.dispose()
    expect(unsubscribe).toHaveBeenCalledTimes(1)
  })
})

describe('before-quit 取消非终态会话', () => {
  it('没有活动会话时直接放行，不调用取消', () => {
    const cancel = vi.fn(async () => {})
    const quit = vi.fn()
    const handler = createBeforeQuitHandler({
      tracker: { activeGenerationId: () => null },
      cancel,
      quit,
      logger: makeLogger(),
      timeoutMs: 20,
    })
    const event = { preventDefault: vi.fn() }

    handler(event)

    expect(event.preventDefault).not.toHaveBeenCalled()
    expect(cancel).not.toHaveBeenCalled()
    expect(quit).not.toHaveBeenCalled()
  })

  it('有活动会话时阻止退出、取消并等待清理后再退出', async () => {
    const gate = deferred()
    const cancel = vi.fn(() => gate.promise)
    const { handler, quit, logger } = makeBeforeQuit(cancel)
    const event = { preventDefault: vi.fn() }

    handler(event)

    expect(event.preventDefault).toHaveBeenCalledTimes(1)
    expect(cancel).toHaveBeenCalledWith('gen-1')
    expect(quit).not.toHaveBeenCalled()

    gate.resolve()
    await vi.waitFor(() => expect(quit).toHaveBeenCalledTimes(1))
    expect(logger.info).toHaveBeenCalledWith('app.quit.cancel-done', { generationId: 'gen-1' })
  })

  it('取消失败仍退出，只记日志', async () => {
    const cancel = vi.fn(async () => {
      throw new Error('清理失败')
    })
    const { handler, quit, logger } = makeBeforeQuit(cancel)
    handler({ preventDefault: vi.fn() })

    await vi.waitFor(() => expect(quit).toHaveBeenCalledTimes(1))
    expect(logger.warn).toHaveBeenCalledWith('app.quit.cancel-failed', {
      generationId: 'gen-1',
      reason: 'Error',
    })
  })

  it('取消超时后强制退出，不无限阻塞', async () => {
    const cancel = vi.fn(() => new Promise<void>(() => {}))
    const { handler, quit, logger } = makeBeforeQuit(cancel, 5)
    handler({ preventDefault: vi.fn() })

    await vi.waitFor(() => expect(quit).toHaveBeenCalledTimes(1))
    expect(logger.warn).toHaveBeenCalledWith('app.quit.cancel-timeout', {
      generationId: 'gen-1',
    })
  })

  it('清理期间再次 before-quit 不重复取消，放行真正退出', async () => {
    const gate = deferred()
    const cancel = vi.fn(() => gate.promise)
    const { handler } = makeBeforeQuit(cancel)

    handler({ preventDefault: vi.fn() })
    const second = { preventDefault: vi.fn() }
    handler(second)
    gate.resolve()
    const third = { preventDefault: vi.fn() }
    handler(third)

    expect(cancel).toHaveBeenCalledTimes(1)
    expect(second.preventDefault).not.toHaveBeenCalled()
    expect(third.preventDefault).not.toHaveBeenCalled()
  })
})

describe('窗口显示后调度启动清扫', () => {
  function makeReadyWindow() {
    const listeners: Array<() => void> = []
    return {
      window: {
        once: (event: string, listener: () => void) => {
          if (event === 'ready-to-show') {
            listeners.push(listener)
          }
        },
      },
      fire: () => {
        for (const listener of listeners) {
          listener()
        }
      },
    }
  }

  it('ready-to-show 之前不扫描，之后后台执行并记录结果', async () => {
    const { window, fire } = makeReadyWindow()
    const sweep = vi.fn(async () => ({ sweptTemp: 2, sweptOrphans: 1, errors: 0 }))
    const logger = makeLogger()
    scheduleSweepAfterShow(window, sweep, logger)

    expect(sweep).not.toHaveBeenCalled()
    fire()

    expect(sweep).toHaveBeenCalledTimes(1)
    await vi.waitFor(() =>
      expect(logger.info).toHaveBeenCalledWith('illustration.sweep.done', {
        sweptTemp: 2,
        sweptOrphans: 1,
        errors: 0,
      }),
    )
  })

  it('清扫失败只记日志，不向首屏抛出', async () => {
    const { window, fire } = makeReadyWindow()
    const sweep = vi.fn(
      async (): Promise<{ sweptTemp: number; sweptOrphans: number; errors: number }> => {
        throw new Error('磁盘错误')
      },
    )
    const logger = makeLogger()
    scheduleSweepAfterShow(window, sweep, logger)

    expect(() => fire()).not.toThrow()
    await vi.waitFor(() =>
      expect(logger.warn).toHaveBeenCalledWith('illustration.sweep.failed', {
        reason: 'Error',
      }),
    )
  })
})

describe('文本客户端装配', () => {
  it('故事生成用默认 240 秒，测试连接用独立 30 秒实例', () => {
    const logger = makeLogger()
    const seen: TextClientOptions[] = []
    const create = (options: TextClientOptions): TextClient => {
      seen.push(options)
      return { complete: async () => 'ok' }
    }

    const clients = createMainTextClients({ logger, create })

    expect(seen).toEqual([{ logger }, { logger, timeoutMs: 30_000 }])
    expect(TEST_TEXT_TIMEOUT_MS).toBe(30_000)
    expect(TEST_TEXT_TIMEOUT_MS).toBeLessThan(DEFAULT_TEXT_TIMEOUT_MS)
    expect(clients.story).not.toBe(clients.test)
  })
})

describe('DB 打开失败：阻塞错误并退出，不重建', () => {
  it('打开失败时 showErrorBox + exit(1)，库路径保持不变、不创建新库', async () => {
    const root = await makeTempRoot()
    const dbPath = join(root, 'library.db')
    await mkdir(dbPath)

    const dialog = { showErrorBox: vi.fn() }
    const app = { exit: vi.fn() }
    const logger = makeLogger()

    const db = openDatabaseOrExit({ dbPath, dialog, app, logger })

    expect(db).toBeNull()
    expect(dialog.showErrorBox).toHaveBeenCalledTimes(1)
    expect(dialog.showErrorBox.mock.calls[0]?.[0]).toBe('无法打开故事库')
    expect(String(dialog.showErrorBox.mock.calls[0]?.[1])).not.toContain(root)
    expect(app.exit).toHaveBeenCalledWith(1)
    expect(logger.error).toHaveBeenCalledWith('app.db.open-failed', expect.any(Object))
    // 不自动重建/清空/换库：路径仍是原来的目录，也没有出现新文件。
    expect((await stat(dbPath)).isDirectory()).toBe(true)
  })

  it('打开成功时不弹框、不退出', async () => {
    const root = await makeTempRoot()
    const dbPath = join(root, 'library.db')
    const dialog = { showErrorBox: vi.fn() }
    const app = { exit: vi.fn() }

    const db = openDatabaseOrExit({ dbPath, dialog, app, logger: makeLogger() })

    expect(db).not.toBeNull()
    expect(dialog.showErrorBox).not.toHaveBeenCalled()
    expect(app.exit).not.toHaveBeenCalled()
    db?.close()
    expect((await stat(dbPath)).isFile()).toBe(true)
  })

  it('迁移失败与打开失败同等处理：提示、退出、保留原库', async () => {
    const root = await makeTempRoot()
    const dbPath = join(root, 'library.db')
    const dialog = { showErrorBox: vi.fn() }
    const app = { exit: vi.fn() }

    const db = openDatabaseOrExit({
      dbPath,
      dialog,
      app,
      logger: makeLogger(),
      migrate: () => {
        throw Object.assign(new Error('故事库升级失败'), {
          code: 'E_DB',
          message: '故事库升级失败',
        })
      },
    })

    expect(db).toBeNull()
    expect(dialog.showErrorBox).toHaveBeenCalledWith('无法打开故事库', '故事库升级失败')
    expect(app.exit).toHaveBeenCalledWith(1)
    // 空库文件可能已被创建，但绝不能被清空/重建。
    expect((await stat(dbPath)).isFile()).toBe(true)
  })
})
