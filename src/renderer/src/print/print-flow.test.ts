import { describe, expect, it, vi } from 'vitest'
import type { IpcResult, PrintRunInput, PrintRunResult } from '@core/contracts'
import { runPrintSession, type PrintSession } from './print-flow'

interface SessionOptions {
  fontsReady?: () => Promise<unknown>
  decode?: () => Promise<void>
  runPrint?: (input: PrintRunInput) => Promise<IpcResult<PrintRunResult>>
  log?: string[]
}

function makeSession(options: SessionOptions = {}) {
  const log = options.log ?? []
  const runPrint = vi.fn(
    options.runPrint ??
      (async (): Promise<IpcResult<PrintRunResult>> => ({
        ok: true,
        data: { status: 'done', filePath: '/tmp/out.pdf' },
      })),
  )
  const unmount = vi.fn(() => {
    log.push('unmount')
  })
  const decode = vi.fn(
    options.decode ??
      (async () => {
        log.push('decode')
      }),
  )

  const session: PrintSession = {
    fontsReady: async () => {
      log.push('fonts')
      return options.fontsReady ? options.fontsReady() : undefined
    },
    images: () => [{ decode }, { decode }],
    runPrint,
    unmount,
  }

  return { session, runPrint, unmount, decode, log }
}

const PDF_INPUT: PrintRunInput = { mode: 'pdf', suggestedFileName: '小故事工坊-月亮.pdf' }

describe('runPrintSession', () => {
  it('先等字体与全部插图 decode，再调用打印通道，最后卸载打印根', async () => {
    const { session, runPrint, unmount, log } = makeSession()

    const outcome = await runPrintSession(session, PDF_INPUT)

    expect(outcome).toEqual({ status: 'done', filePath: '/tmp/out.pdf' })
    expect(log).toEqual(['fonts', 'decode', 'decode', 'unmount'])
    expect(runPrint).toHaveBeenCalledWith(PDF_INPUT)
    expect(unmount).toHaveBeenCalledTimes(1)
  })

  it('任一张插图 decode 失败：中止、返回 E_PRINT_IO、不调用打印通道、仍卸载', async () => {
    let call = 0
    const { session, runPrint, unmount } = makeSession({
      decode: async () => {
        call += 1
        if (call === 2) {
          throw new Error('broken image')
        }
      },
    })

    const outcome = await runPrintSession(session, PDF_INPUT)

    expect(outcome).toEqual({
      status: 'failed',
      error: expect.objectContaining({ code: 'E_PRINT_IO' }),
    })
    expect(runPrint).not.toHaveBeenCalled()
    expect(unmount).toHaveBeenCalledTimes(1)
  })

  it('字体就绪失败同样中止并返回 E_PRINT_IO', async () => {
    const { session, runPrint, decode } = makeSession({
      fontsReady: async () => {
        throw new Error('fonts unavailable')
      },
    })

    const outcome = await runPrintSession(session, PDF_INPUT)

    expect(outcome).toEqual({
      status: 'failed',
      error: expect.objectContaining({ code: 'E_PRINT_IO' }),
    })
    expect(decode).not.toHaveBeenCalled()
    expect(runPrint).not.toHaveBeenCalled()
  })

  it('主进程返回的失败（如 E_NOT_FOUND）原样透出，并卸载打印根', async () => {
    const { session, unmount } = makeSession({
      runPrint: async () => ({
        ok: false,
        error: { code: 'E_NOT_FOUND', message: '故事不存在' },
      }),
    })

    const outcome = await runPrintSession(session, PDF_INPUT)

    expect(outcome).toEqual({
      status: 'failed',
      error: { code: 'E_NOT_FOUND', message: '故事不存在' },
    })
    expect(unmount).toHaveBeenCalledTimes(1)
  })

  it('通道抛错（contextBridge 异常）收敛为 E_PRINT_IO', async () => {
    const { session } = makeSession({
      runPrint: async () => {
        throw new Error('bridge broken')
      },
    })

    const outcome = await runPrintSession(session, PDF_INPUT)

    expect(outcome).toEqual({
      status: 'failed',
      error: expect.objectContaining({ code: 'E_PRINT_IO' }),
    })
  })

  it('用户取消 → cancelled，不当作错误', async () => {
    const { session } = makeSession({
      runPrint: async () => ({ ok: true, data: { status: 'cancelled' } }),
    })

    await expect(runPrintSession(session, { mode: 'system' })).resolves.toEqual({
      status: 'cancelled',
    })
  })
})
