import {
  ERROR_CODES,
  serviceError,
  serializeServiceError,
  toServiceError,
} from '@core/contracts/errors'
import type { ServiceError } from '@core/contracts/errors'
import { IPC_CHANNELS } from '@core/contracts/ipc'
import type { InvokeChannel, InvokeInput, InvokeOutput, IpcResult } from '@core/contracts/ipc'
import type {
  LibraryExportResult,
  LibraryImportResult,
  PrintRunInput,
  PrintRunResult,
} from '@core/contracts/types'
import type { Logger } from '@core/logging/logger'
import type { SettingsService } from '@core/settings/settings-service'
import type { StoryService } from '@core/story-service/story-service'
import { defaultPdfFileName, sanitizeFileNameTitle } from '../print/file-name'
import type { PrintTarget } from '../print/print-runner'
import { validateInvokePayload } from './validators'

/**
 * IPC 装配（spec §6.2 / §6.4）：17 个 invoke 通道的薄 handler。
 *
 * 每个 handler 只做「校验 → 调 service → 错误映射」，不含业务状态；
 * 依赖以结构化接口注入，单测不加载 Electron。
 */

export interface IpcMainLike {
  handle(
    channel: string,
    listener: (event: unknown, payload: unknown) => Promise<IpcResult<unknown>>,
  ): void
}

export interface WebContentsLike {
  send(channel: string, payload: unknown): void
  isDestroyed(): boolean
}

export interface MainWindowLike {
  webContents: WebContentsLike
}

export interface FileFilterLike {
  name: string
  extensions: string[]
}

export interface SaveDialogOptionsLike {
  title: string
  defaultPath: string
  filters: FileFilterLike[]
}

export interface OpenDialogOptionsLike {
  title: string
  properties: string[]
  filters: FileFilterLike[]
}

export interface SaveDialogResultLike {
  canceled: boolean
  filePath?: string
}

export interface OpenDialogResultLike {
  canceled: boolean
  filePaths?: string[]
}

/** 保存/打开框只在 main 调用；渲染层拿不到路径。 */
export interface IpcDialogs {
  showSaveDialog(options: SaveDialogOptionsLike): Promise<SaveDialogResultLike>
  showOpenDialog(options: OpenDialogOptionsLike): Promise<OpenDialogResultLike>
}

export interface PrintRunner {
  printToPdf(target: PrintTarget, outPath: string): Promise<PrintRunResult>
  printSystem(target: PrintTarget): Promise<PrintRunResult>
}

export interface RegisterIpcOptions {
  ipcMain: IpcMainLike
  story: StoryService
  settings: SettingsService
  dialogs: IpcDialogs
  printRunner: PrintRunner
  logger: Logger
  /** 当前主窗口；未创建或已销毁时返回 null（打印不可用）。 */
  getMainWindow: () => MainWindowLike | null
  /** 22 号票的默认导出文件名（注入时钟）。 */
  defaultLibraryFileName: () => string
}

const ZIP_FILTER: FileFilterLike = { name: 'ZIP', extensions: ['zip'] }
const PDF_FILTER: FileFilterLike = { name: 'PDF', extensions: ['pdf'] }

/** 保存框/系统打印取消时视为 `cancelled`，不当作错误。 */
function pickedPath(result: { canceled: boolean; filePath?: string }): string | null {
  if (result.canceled) {
    return null
  }
  const filePath = result.filePath ?? ''
  return filePath.length === 0 ? null : filePath
}

/** 建议名清洗：去扩展名后复用 24 号票的非法字符规则，再补回 `.pdf`。 */
export function sanitizeSuggestedPdfFileName(suggested: string): string {
  const trimmed = suggested.trim()
  const withoutExtension = trimmed.toLowerCase().endsWith('.pdf')
    ? trimmed.slice(0, -'.pdf'.length)
    : trimmed
  return `${sanitizeFileNameTitle(withoutExtension)}.pdf`
}

function errorReason(error: unknown): string {
  return error instanceof Error ? error.name : typeof error
}

/** 装配 17 个 handler；返回后渲染层即可 invoke。 */
export function registerIpcHandlers(options: RegisterIpcOptions): void {
  const { ipcMain, story, settings, dialogs, printRunner, logger } = options

  async function exportLibrary(): Promise<LibraryExportResult> {
    const result = await dialogs.showSaveDialog({
      title: '导出故事库',
      defaultPath: options.defaultLibraryFileName(),
      filters: [ZIP_FILTER],
    })
    const filePath = pickedPath(result)
    if (filePath === null) {
      return { status: 'cancelled' }
    }
    const summary = await story.exportLibrary(filePath)
    return {
      status: 'done',
      filePath,
      storyCount: summary.storyCount,
      illustrationCount: summary.illustrationCount,
    }
  }

  async function importLibrary(): Promise<LibraryImportResult> {
    const result = await dialogs.showOpenDialog({
      title: '导入故事库',
      properties: ['openFile'],
      filters: [ZIP_FILTER],
    })
    const filePath = result.canceled ? undefined : result.filePaths?.[0]
    if (filePath === undefined || filePath.length === 0) {
      return { status: 'cancelled' }
    }
    const summary = await story.importLibrary(filePath)
    return { status: 'done', ...summary }
  }

  async function runPrint(input: PrintRunInput): Promise<PrintRunResult> {
    const window = options.getMainWindow()
    if (window === null || window.webContents.isDestroyed()) {
      throw printUnavailable()
    }
    const target: PrintTarget = {
      webContents: window.webContents as unknown as PrintTarget['webContents'],
    }
    if (input.mode === 'system') {
      return printRunner.printSystem(target)
    }

    const suggested = input.suggestedFileName
    const defaultPath =
      suggested === undefined ? defaultPdfFileName('故事') : sanitizeSuggestedPdfFileName(suggested)
    const result = await dialogs.showSaveDialog({
      title: '导出 PDF',
      defaultPath,
      filters: [PDF_FILTER],
    })
    const filePath = pickedPath(result)
    if (filePath === null) {
      return { status: 'cancelled' }
    }
    return printRunner.printToPdf(target, filePath)
  }

  const handlers: {
    [C in InvokeChannel]: (input: InvokeInput<C>) => Promise<InvokeOutput<C>>
  } = {
    'story:generate': (input) => story.generate(input),
    'story:retry-generation': (input) => story.retryGeneration(input),
    'story:retry-illustration': (input) => story.retryIllustration(input),
    'story:skip-illustration': (input) => story.skipIllustration(input),
    'story:cancel-generation': (input) => story.cancelGeneration(input),
    'story:list': (input) => story.list(input),
    'story:load': (input) => story.load(input),
    'story:delete': (input) => story.deleteStory(input),
    'story:get-active-generation': () => story.getActiveGeneration(),
    'library:export': () => exportLibrary(),
    'library:import': () => importLibrary(),
    'story:build-print-document': (input) => story.buildPrintDocument(input),
    'print:run': (input) => runPrint(input),
    'settings:get': () => settings.get(),
    'settings:update': (patch) => settings.update(patch),
    'settings:test-text': (input) => settings.testText(input),
    'settings:test-image': (input) => settings.testImage(input),
  }

  for (const channel of Object.values(IPC_CHANNELS) as InvokeChannel[]) {
    ipcMain.handle(channel, async (_event, payload) => {
      try {
        const input = validateInvokePayload(channel, payload)
        const data = await (handlers[channel] as (validated: unknown) => Promise<unknown>)(input)
        return { ok: true, data }
      } catch (error) {
        const failure = toServiceError(error)
        logger.warn('ipc.error', {
          channel,
          code: failure.code,
          ...(failure.code === ERROR_CODES.internal ? { reason: errorReason(error) } : {}),
        })
        return { ok: false, error: serializeServiceError(failure) }
      }
    })
  }
}

function printUnavailable(): ServiceError {
  return serviceError(ERROR_CODES.printIo, '打印窗口不可用')
}
