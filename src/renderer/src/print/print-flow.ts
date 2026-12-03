import type { IpcResult, PrintRunInput, PrintRunResult, ServiceError } from '@core/contracts'
import { ERROR_CODES, serviceError } from '@core/contracts/errors'

/**
 * 打印会话编排（spec §7.6 / §8.2），与 React/DOM 解耦，便于用假对象测试：
 *
 * 1. 等 `document.fonts.ready`；
 * 2. 等打印根内全部插图 `decode()`——任一失败即中止，绝不静默生成缺图 PDF；
 * 3. 调用 `window.storiette.runPrint`；
 * 4. 成功/取消/失败都卸载打印根（由调用方在 `finally` 语义下执行一次）。
 */

export interface PrintableImage {
  decode(): Promise<void>
}

export interface PrintSession {
  fontsReady(): Promise<unknown>
  images(): readonly PrintableImage[]
  runPrint(input: PrintRunInput): Promise<IpcResult<PrintRunResult>>
  unmount(): void
}

export type PrintOutcome =
  | { status: 'done'; filePath?: string }
  | { status: 'cancelled' }
  | { status: 'failed'; error: ServiceError }

const READY_FAILED_MESSAGE = '打印准备失败，请重试'

function readinessError(): ServiceError {
  return serviceError(ERROR_CODES.printIo, READY_FAILED_MESSAGE)
}

export async function runPrintSession(
  session: PrintSession,
  input: PrintRunInput,
): Promise<PrintOutcome> {
  try {
    try {
      await session.fontsReady()
      await Promise.all(session.images().map((image) => image.decode()))
    } catch {
      return { status: 'failed', error: readinessError() }
    }

    let result: IpcResult<PrintRunResult>
    try {
      result = await session.runPrint(input)
    } catch {
      return { status: 'failed', error: readinessError() }
    }

    if (!result.ok) {
      return { status: 'failed', error: result.error }
    }
    if (result.data.status === 'cancelled') {
      return { status: 'cancelled' }
    }
    return result.data.filePath === undefined
      ? { status: 'done' }
      : { status: 'done', filePath: result.data.filePath }
  } finally {
    session.unmount()
  }
}
