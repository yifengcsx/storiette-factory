import { createElement, useCallback, useRef, useState } from 'react'
import { flushSync } from 'react-dom'
import { createRoot } from 'react-dom/client'
import type { PrintDocument, PrintMode, PrintRunInput } from '@core/contracts'
import { ERROR_CODES, serviceError } from '@core/contracts/errors'
import { PrintRoot } from './PrintRoot'
import { runPrintSession, type PrintOutcome, type PrintSession } from './print-flow'

/** 打印根挂在 `document.body` 下，屏幕隐藏、打印可见（spec §7.6）。 */
const PRINT_ROOT_ID = 'print-root'

const BUSY_MESSAGE = '正在打印，请稍候'

export interface StartPrintInput {
  mode: PrintMode
  /** 本次「保留拼音」开关；与 `PrintDocument.includePinyin` 回显值解耦。 */
  includePinyin: boolean
  suggestedFileName?: string
}

export interface UsePrintResult {
  /** 打印进行中：弹层按钮据此禁用，避免重复触发。 */
  busy: boolean
  start(input: StartPrintInput): Promise<PrintOutcome>
}

export function usePrint(document: PrintDocument): UsePrintResult {
  const [busy, setBusy] = useState(false)
  const inFlight = useRef(false)
  const documentRef = useRef(document)
  documentRef.current = document

  const start = useCallback(async (input: StartPrintInput): Promise<PrintOutcome> => {
    if (inFlight.current) {
      return {
        status: 'failed',
        error: serviceError(ERROR_CODES.busy, BUSY_MESSAGE),
      }
    }
    inFlight.current = true
    setBusy(true)

    const previous = globalThis.document.getElementById(PRINT_ROOT_ID)
    previous?.remove()
    const container = globalThis.document.createElement('div')
    container.id = PRINT_ROOT_ID
    globalThis.document.body.appendChild(container)
    const root = createRoot(container)

    try {
      flushSync(() => {
        root.render(
          createElement(PrintRoot, {
            document: documentRef.current,
            includePinyin: input.includePinyin,
          }),
        )
      })
    } catch {
      root.unmount()
      container.remove()
      setBusy(false)
      inFlight.current = false
      return {
        status: 'failed',
        error: serviceError(ERROR_CODES.printIo, '打印稿渲染失败，请重试'),
      }
    }

    const runInput: PrintRunInput =
      input.mode === 'pdf' && input.suggestedFileName !== undefined
        ? { mode: 'pdf', suggestedFileName: input.suggestedFileName }
        : { mode: input.mode }

    const session: PrintSession = {
      fontsReady: () => globalThis.document.fonts.ready,
      images: () => Array.from(container.querySelectorAll('img')),
      runPrint: (request) => globalThis.window.storiette.runPrint(request),
      unmount: () => {
        root.unmount()
        container.remove()
      },
    }

    try {
      return await runPrintSession(session, runInput)
    } finally {
      setBusy(false)
      inFlight.current = false
    }
  }, [])

  return { busy, start }
}
