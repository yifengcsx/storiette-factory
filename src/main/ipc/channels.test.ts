import { describe, expect, it, vi } from 'vitest'
import { IPC_CHANNELS, type IpcResult } from '@core/contracts'
import type { ServiceError } from '@core/contracts/errors'
import type {
  ActiveGenerationView,
  PrintRunResult,
  PrintDocument,
  StoryDetail,
  SettingsView,
} from '@core/contracts/types'
import type { SettingsService } from '@core/settings/settings-service'
import type { StoryService } from '@core/story-service/story-service'
import {
  registerIpcHandlers,
  type IpcDialogs,
  type IpcMainLike,
  type MainWindowLike,
  type PrintRunner,
} from './channels'

type InvokeHandler = (event: unknown, payload: unknown) => Promise<IpcResult<unknown>>

const SETTINGS_VIEW: SettingsView = {
  text: { baseUrl: '', model: '', key: { configured: false, hint: '' } },
  image: { model: 'wan2.7-image', key: { configured: false, hint: '' } },
  reader: { fontSize: 'm', nightMode: false, pinyinVisible: true },
  studio: { lastAgeBand: '6-7' },
  secretStorage: 'available',
}

const STORY_DETAIL: StoryDetail = {
  id: 'story-1',
  title: '月亮上的小兔子',
  mainTag: '勇气',
  subTags: ['友谊'],
  wordCount: 380,
  createdAt: '2026-12-02T00:00:00.000Z',
  ageBand: '6-7',
  mode: 'inspiration',
  inspiration: '月亮',
  paragraphs: ['从前有一只小兔子。'],
  images: [],
}

const PRINT_DOCUMENT: PrintDocument = {
  title: '月亮上的小兔子',
  meta: {
    ageBand: '6-7',
    tags: ['勇气'],
    wordCount: 380,
    createdAt: '2026-12-02T00:00:00.000Z',
  },
  includePinyin: false,
  blocks: [],
}

function makeIpcMain() {
  const handlers = new Map<string, InvokeHandler>()
  const ipcMain: IpcMainLike = {
    handle: (channel, listener) => {
      handlers.set(channel, listener)
    },
  }
  const invoke = (channel: string, payload?: unknown): Promise<IpcResult<unknown>> => {
    const handler = handlers.get(channel)
    if (handler === undefined) {
      throw new Error(`未注册通道：${channel}`)
    }
    return handler({}, payload)
  }
  return { ipcMain, handlers, invoke }
}

function makeStoryService() {
  return {
    generate: vi.fn(async () => ({ generationId: 'gen-1' })),
    retryGeneration: vi.fn(async () => {}),
    retryIllustration: vi.fn(async () => {}),
    skipIllustration: vi.fn(async () => {}),
    cancelGeneration: vi.fn(async () => {}),
    list: vi.fn(async () => []),
    load: vi.fn(async () => STORY_DETAIL),
    deleteStory: vi.fn(async () => {}),
    getActiveGeneration: vi.fn(async (): Promise<ActiveGenerationView | null> => null),
    buildPrintDocument: vi.fn(async () => PRINT_DOCUMENT),
    exportLibrary: vi.fn(async () => ({ storyCount: 2, illustrationCount: 3 })),
    importLibrary: vi.fn(async () => ({
      imported: 1,
      skipped: 0,
      failed: 0,
      warnings: [],
    })),
    subscribe: vi.fn(() => () => {}),
  }
}

function makeSettingsService() {
  return {
    get: vi.fn(async () => SETTINGS_VIEW),
    update: vi.fn(async () => SETTINGS_VIEW),
    testText: vi.fn(async () => ({ ok: true, latencyMs: 12 })),
    testImage: vi.fn(async () => ({ ok: true, latencyMs: 34 })),
  }
}

function makeLogger() {
  return {
    debug: vi.fn(),
    info: vi.fn(),
    warn: vi.fn(),
    error: vi.fn(),
  }
}

function makeDialogs(overrides: Partial<IpcDialogs> = {}): IpcDialogs {
  return {
    showSaveDialog: vi.fn(async () => ({ canceled: false, filePath: '/tmp/out.zip' })),
    showOpenDialog: vi.fn(async () => ({ canceled: false, filePaths: ['/tmp/in.zip'] })),
    ...overrides,
  }
}

function makePrintRunner(overrides: Partial<PrintRunner> = {}): PrintRunner {
  return {
    printToPdf: vi.fn(async (): Promise<PrintRunResult> => ({
      status: 'done',
      filePath: '/tmp/a.pdf',
    })),
    printSystem: vi.fn(async (): Promise<PrintRunResult> => ({ status: 'done' })),
    ...overrides,
  }
}

function makeWindow(destroyed = false): { window: MainWindowLike; sent: Array<[string, unknown]> } {
  const sent: Array<[string, unknown]> = []
  const window: MainWindowLike = {
    webContents: {
      send: (channel, payload) => {
        sent.push([channel, payload])
      },
      isDestroyed: () => destroyed,
    },
  }
  return { window, sent }
}

function setup(
  options: {
    dialogs?: IpcDialogs
    printRunner?: PrintRunner
    window?: MainWindowLike | null
    defaultExportFileName?: string
  } = {},
) {
  const { ipcMain, handlers, invoke } = makeIpcMain()
  const story = makeStoryService()
  const settings = makeSettingsService()
  const logger = makeLogger()
  const dialogs = options.dialogs ?? makeDialogs()
  const printRunner = options.printRunner ?? makePrintRunner()
  const window = options.window === undefined ? makeWindow().window : options.window

  registerIpcHandlers({
    ipcMain,
    story: story as unknown as StoryService,
    settings: settings as unknown as SettingsService,
    dialogs,
    printRunner,
    logger,
    getMainWindow: () => window,
    defaultLibraryFileName: () => options.defaultExportFileName ?? 'storiette-library-20261203.zip',
  })

  return { handlers, invoke, story, settings, logger, dialogs, printRunner, window }
}

function failure(result: IpcResult<unknown>): ServiceError {
  if (result.ok) {
    throw new Error(`预期失败，但成功了：${JSON.stringify(result.data)}`)
  }
  return result.error
}

describe('IPC handler 注册与统一包装', () => {
  it('恰好注册 17 个 invoke 通道，与契约一一对应', () => {
    const { handlers } = setup()
    expect([...handlers.keys()].sort()).toEqual(Object.values(IPC_CHANNELS).sort())
    expect(handlers.size).toBe(17)
    for (const handler of handlers.values()) {
      expect(typeof handler).toBe('function')
    }
  })

  it('成功时返回 {ok:true,data}，并转发校验后的入参', async () => {
    const { invoke, story, settings } = setup()

    const list = await invoke('story:list', { tag: '勇气' })
    expect(list).toEqual({ ok: true, data: [] })
    expect(story.list).toHaveBeenCalledWith({ tag: '勇气' })

    const generated = await invoke('story:generate', {
      ageBand: '6-7',
      mode: 'inspiration',
      inspiration: '  月亮  ',
    })
    expect(generated).toEqual({ ok: true, data: { generationId: 'gen-1' } })
    expect(story.generate).toHaveBeenCalledWith({
      ageBand: '6-7',
      mode: 'inspiration',
      inspiration: '月亮',
      regenerate: false,
    })

    const view = await invoke('settings:get')
    expect(view).toEqual({ ok: true, data: SETTINGS_VIEW })
    expect(settings.get).toHaveBeenCalledTimes(1)
  })

  it('story:delete 校验后转发 storyId，E_NOT_FOUND 原样返回', async () => {
    const { invoke, story } = setup()

    expect(await invoke('story:delete', { storyId: ' story-1 ' })).toEqual({
      ok: true,
      data: undefined,
    })
    expect(story.deleteStory).toHaveBeenCalledWith({ storyId: 'story-1' })

    story.deleteStory.mockRejectedValueOnce(
      Object.assign(new Error('故事不存在'), {
        code: 'E_NOT_FOUND',
        message: '故事不存在',
      }),
    )
    const error = failure(await invoke('story:delete', { storyId: 'missing' }))
    expect(error.code).toBe('E_NOT_FOUND')
    expect(error.message).toBe('故事不存在')
  })

  it('story:get-active-generation 无入参，原样返回快照或 null', async () => {
    const { invoke, story } = setup()

    expect(await invoke('story:get-active-generation')).toEqual({ ok: true, data: null })
    story.getActiveGeneration.mockResolvedValueOnce({
      generationId: 'gen-1',
      phase: 'failed',
      failureStage: 'text',
    })
    expect(await invoke('story:get-active-generation')).toEqual({
      ok: true,
      data: { generationId: 'gen-1', phase: 'failed', failureStage: 'text' },
    })
    expect(story.getActiveGeneration).toHaveBeenCalledTimes(2)

    const error = failure(await invoke('story:get-active-generation', { generationId: 'g' }))
    expect(error.code).toBe('E_INVALID_INPUT')
    expect(story.getActiveGeneration).toHaveBeenCalledTimes(2)
  })

  it('非法入参返回 E_INVALID_INPUT，service 不被调用', async () => {
    const { invoke, story } = setup()

    const result = await invoke('story:generate', { ageBand: '3-4', mode: 'surprise' })
    const error = failure(result)

    expect(error.code).toBe('E_INVALID_INPUT')
    expect(error.message).toMatch(/年龄带/)
    expect(Object.keys(error).sort()).toEqual(['code', 'message'])
    expect(story.generate).not.toHaveBeenCalled()
  })

  it('未知键同样被拒绝', async () => {
    const { invoke, settings } = setup()
    const error = failure(await invoke('settings:update', { text: { proxy: 'x' } }))
    expect(error.code).toBe('E_INVALID_INPUT')
    expect(error.message).toMatch(/未知键/)
    expect(settings.update).not.toHaveBeenCalled()
  })

  it('结构化服务错误保留 code/message/details，不携带堆栈', async () => {
    const { invoke, story, logger } = setup()
    story.load.mockRejectedValueOnce(
      Object.assign(new Error('故事不存在'), {
        code: 'E_NOT_FOUND',
        message: '故事不存在',
        details: { storyId: 's-9' },
        stack: 'Error: 故事不存在\n    at /Users/alice/secret.ts:1:1',
      }),
    )

    const error = failure(await invoke('story:load', { storyId: 's-9' }))

    expect(error).toEqual({
      code: 'E_NOT_FOUND',
      message: '故事不存在',
      details: { storyId: 's-9' },
    })
    expect(Object.keys(error).sort()).toEqual(['code', 'details', 'message'])
    expect(JSON.stringify(error)).not.toContain('/Users/alice')
    expect(logger.warn).toHaveBeenCalledWith('ipc.error', {
      channel: 'story:load',
      code: 'E_NOT_FOUND',
    })
  })

  it('未预期异常收敛为 E_INTERNAL 通用消息，内部细节只进日志', async () => {
    const { invoke, story, logger } = setup()
    story.list.mockRejectedValueOnce(
      new Error('ENOENT: no such file, open /Users/alice/private/library.db'),
    )

    const error = failure(await invoke('story:list', undefined))

    expect(error).toEqual({ code: 'E_INTERNAL', message: '发生未知错误，请稍后重试' })
    expect(JSON.stringify(error)).not.toContain('/Users/alice')
    expect(JSON.stringify(error)).not.toContain('stack')
    expect(logger.warn).toHaveBeenCalledWith('ipc.error', {
      channel: 'story:list',
      code: 'E_INTERNAL',
      reason: 'Error',
    })
  })
})

describe('library:export / library:import 对话框', () => {
  it('导出取消不是错误，且不调用归档', async () => {
    const dialogs = makeDialogs({ showSaveDialog: vi.fn(async () => ({ canceled: true })) })
    const { invoke, story } = setup({ dialogs })

    expect(await invoke('library:export')).toEqual({ ok: true, data: { status: 'cancelled' } })
    expect(story.exportLibrary).not.toHaveBeenCalled()
  })

  it('导出成功透传结果，保存框默认名来自注入函数', async () => {
    const dialogs = makeDialogs()
    const { invoke } = setup({ dialogs, defaultExportFileName: 'storiette-library-20261203.zip' })

    const result = await invoke('library:export')

    expect(result).toEqual({
      ok: true,
      data: {
        status: 'done',
        filePath: '/tmp/out.zip',
        storyCount: 2,
        illustrationCount: 3,
      },
    })
    expect(dialogs.showSaveDialog).toHaveBeenCalledWith({
      title: '导出故事库',
      defaultPath: 'storiette-library-20261203.zip',
      filters: [{ name: 'ZIP', extensions: ['zip'] }],
    })
  })

  it('渲染进程不能给导出传路径', async () => {
    const { invoke, dialogs, story } = setup()
    const error = failure(await invoke('library:export', { path: '/tmp/evil.zip' }))
    expect(error.code).toBe('E_INVALID_INPUT')
    expect(dialogs.showSaveDialog).not.toHaveBeenCalled()
    expect(story.exportLibrary).not.toHaveBeenCalled()
  })

  it('导入取消与空路径都返回 cancelled', async () => {
    const canceled = makeDialogs({ showOpenDialog: vi.fn(async () => ({ canceled: true })) })
    const empty = makeDialogs({ showOpenDialog: vi.fn(async () => ({ canceled: false })) })

    for (const dialogs of [canceled, empty]) {
      const { invoke, story } = setup({ dialogs })
      expect(await invoke('library:import')).toEqual({
        ok: true,
        data: { status: 'cancelled' },
      })
      expect(story.importLibrary).not.toHaveBeenCalled()
    }
  })

  it('导入成功透传计数，打开框只允许单文件 ZIP', async () => {
    const dialogs = makeDialogs()
    const { invoke } = setup({ dialogs })

    expect(await invoke('library:import')).toEqual({
      ok: true,
      data: { status: 'done', imported: 1, skipped: 0, failed: 0, warnings: [] },
    })
    expect(dialogs.showOpenDialog).toHaveBeenCalledWith({
      title: '导入故事库',
      properties: ['openFile'],
      filters: [{ name: 'ZIP', extensions: ['zip'] }],
    })
  })

  it('导入失败保留归档错误码', async () => {
    const { invoke, story } = setup()
    story.importLibrary.mockRejectedValueOnce(
      Object.assign(new Error('导入包格式损坏'), {
        code: 'E_IMPORT_FORMAT',
        message: '导入包格式损坏',
      }),
    )

    const error = failure(await invoke('library:import'))
    expect(error.code).toBe('E_IMPORT_FORMAT')
    expect(error.message).toBe('导入包格式损坏')
  })
})

describe('print:run', () => {
  it('pdf 取消返回 cancelled，且不打印', async () => {
    const dialogs = makeDialogs({ showSaveDialog: vi.fn(async () => ({ canceled: true })) })
    const { invoke, printRunner } = setup({ dialogs })

    expect(await invoke('print:run', { mode: 'pdf' })).toEqual({
      ok: true,
      data: { status: 'cancelled' },
    })
    expect(printRunner.printToPdf).not.toHaveBeenCalled()
  })

  it('pdf 缺省建议名使用「小故事工坊-故事.pdf」', async () => {
    const dialogs = makeDialogs()
    const { invoke, printRunner } = setup({ dialogs })

    expect(await invoke('print:run', { mode: 'pdf' })).toEqual({
      ok: true,
      data: { status: 'done', filePath: '/tmp/a.pdf' },
    })
    expect(dialogs.showSaveDialog).toHaveBeenCalledWith({
      title: '导出 PDF',
      defaultPath: '小故事工坊-故事.pdf',
      filters: [{ name: 'PDF', extensions: ['pdf'] }],
    })
    expect(printRunner.printToPdf).toHaveBeenCalledTimes(1)
  })

  it('pdf 由主进程清洗建议文件名的非法字符', async () => {
    const dialogs = makeDialogs()
    const { invoke } = setup({ dialogs })

    await invoke('print:run', { mode: 'pdf', suggestedFileName: '小故事工坊-月/亮:夜?.pdf' })

    expect(dialogs.showSaveDialog).toHaveBeenCalledWith({
      title: '导出 PDF',
      defaultPath: '小故事工坊-月_亮_夜_.pdf',
      filters: [{ name: 'PDF', extensions: ['pdf'] }],
    })
  })

  it('system 模式忽略建议名、不弹保存框', async () => {
    const { invoke, dialogs, printRunner } = setup()

    expect(
      await invoke('print:run', { mode: 'system', suggestedFileName: '/tmp/should-ignore.pdf' }),
    ).toEqual({ ok: true, data: { status: 'done' } })
    expect(dialogs.showSaveDialog).not.toHaveBeenCalled()
    expect(printRunner.printSystem).toHaveBeenCalledTimes(1)
  })

  it('打印失败返回 E_PRINT_IO', async () => {
    const runner = makePrintRunner({
      printToPdf: vi.fn(async () => {
        throw Object.assign(new Error('打印失败'), {
          code: 'E_PRINT_IO',
          message: '打印失败，请稍后重试',
        })
      }),
    })
    const { invoke } = setup({ printRunner: runner })

    const error = failure(await invoke('print:run', { mode: 'pdf' }))
    expect(error.code).toBe('E_PRINT_IO')
    expect(error.message).toBe('打印失败，请稍后重试')
  })

  it('主窗口不可用时返回 E_PRINT_IO', async () => {
    const { invoke } = setup({ window: null })
    const error = failure(await invoke('print:run', { mode: 'system' }))
    expect(error.code).toBe('E_PRINT_IO')
  })
})
