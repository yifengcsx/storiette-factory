import { writeFile as nodeWriteFile } from 'node:fs/promises'
import type { PrintToPDFOptions, WebContentsPrintOptions } from 'electron'
import { ERROR_CODES, serviceError } from '../../core/contracts/errors'
import type { PrintRunResult } from '../../core/contracts/types'

/**
 * 打印执行通道（spec §8.2）。本票只提供可调用类，`print:run` IPC 由 26 号票注册。
 *
 * 两个通道作用于同一个窗口、同一份打印 DOM、同一套 CSS；差异只在 Chromium
 * 打印管线的最后一步。页眉/页脚一律由 `@page` margin box 生成，不使用
 * Chromium 的 header/footer 模板。
 */

export interface PrintTarget {
  webContents: {
    printToPDF(options: PrintToPDFOptions): Promise<Uint8Array>
    print(
      options: WebContentsPrintOptions,
      callback: (success: boolean, failureReason: string) => void,
    ): void
  }
}

export interface PrintRunnerIo {
  writeFile(path: string, data: Uint8Array): Promise<void>
}

const PRINT_FAILED_MESSAGE = '打印失败，请稍后重试'

/** spec §8.2：导出 PDF 的 `printToPDF` 参数（`displayHeaderFooter` 保持默认 false）。 */
export function buildPdfPrintOptions(): PrintToPDFOptions {
  return {
    pageSize: 'A4',
    preferCSSPageSize: true,
    printBackground: true,
    margins: { top: 0, bottom: 0, left: 0, right: 0 },
  }
}

/** spec §8.2：系统打印参数；份数/双面/页码范围交给系统对话框。 */
export function buildSystemPrintOptions(): WebContentsPrintOptions {
  return {
    silent: false,
    printBackground: true,
    pageSize: 'A4',
    scaleFactor: 100,
    margins: { marginType: 'none' },
  }
}

async function writePdf(
  target: PrintTarget,
  outPath: string,
  io: PrintRunnerIo,
): Promise<PrintRunResult> {
  let data: Uint8Array
  try {
    data = await target.webContents.printToPDF(buildPdfPrintOptions())
    await io.writeFile(outPath, data)
  } catch {
    throw serviceError(ERROR_CODES.printIo, PRINT_FAILED_MESSAGE)
  }
  return { status: 'done', filePath: outPath }
}

/**
 * 导出 PDF：字节由调用方给出的路径写入（保存框与路径选择归 26）。
 * 取消保存框发生在调用本函数之前，由 26 返回 `cancelled`；
 * 这里只有真实打印/写盘失败，统一 `E_PRINT_IO`。
 */
export async function printToPdf(
  target: PrintTarget,
  outPath: string,
  io: PrintRunnerIo = { writeFile: nodeWriteFile },
): Promise<PrintRunResult> {
  return writePdf(target, outPath, io)
}

/**
 * 系统打印：`silent:false` 打开系统对话框。Electron 45.5.0 的回调语义是
 * `(success, failureReason)`，用户取消时 `success=false` 且
 * `failureReason='cancelled'`；其他失败原因一律 `E_PRINT_IO`。
 */
export async function printSystem(target: PrintTarget): Promise<PrintRunResult> {
  return new Promise<PrintRunResult>((resolve, reject) => {
    const settle = (success: boolean, failureReason: string): void => {
      if (success) {
        resolve({ status: 'done' })
        return
      }
      if (failureReason === 'cancelled') {
        resolve({ status: 'cancelled' })
        return
      }
      reject(serviceError(ERROR_CODES.printIo, PRINT_FAILED_MESSAGE))
    }

    try {
      target.webContents.print(buildSystemPrintOptions(), settle)
    } catch {
      reject(serviceError(ERROR_CODES.printIo, PRINT_FAILED_MESSAGE))
    }
  })
}
