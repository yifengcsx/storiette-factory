import type { PrintToPDFOptions, WebContentsPrintOptions } from 'electron'
import { describe, expect, it, vi } from 'vitest'
import type { PrintRunResult } from '../../core/contracts/types'
import { printSystem, printToPdf, type PrintTarget } from './print-runner'

interface StubBehavior {
  pdf?: (options: PrintToPDFOptions) => Promise<Uint8Array>
  system?: (options: WebContentsPrintOptions) => {
    success: boolean
    failureReason: string
  }
}

function stubTarget(behavior: StubBehavior = {}) {
  const pdfCalls: PrintToPDFOptions[] = []
  const systemCalls: WebContentsPrintOptions[] = []

  const target: PrintTarget = {
    webContents: {
      printToPDF: (options) => {
        pdfCalls.push(options)
        return behavior.pdf ? behavior.pdf(options) : Promise.resolve(new Uint8Array([1, 2, 3]))
      },
      print: (options, callback) => {
        systemCalls.push(options)
        const outcome = behavior.system?.(options) ?? { success: true, failureReason: '' }
        queueMicrotask(() => callback(outcome.success, outcome.failureReason))
      },
    },
  }

  return { target, pdfCalls, systemCalls }
}

describe('printToPdf', () => {
  it('按 spec §8.2 传入 A4 / 优先 CSS 页尺寸 / 背景 / 四边 0 边距，且不下发 header/footer 模板', async () => {
    const { target, pdfCalls } = stubTarget()

    await printToPdf(target, '/tmp/out.pdf', { writeFile: async () => {} })

    expect(pdfCalls).toHaveLength(1)
    expect(pdfCalls[0]).toEqual({
      pageSize: 'A4',
      preferCSSPageSize: true,
      printBackground: true,
      margins: { top: 0, bottom: 0, left: 0, right: 0 },
    })
    expect(pdfCalls[0]).not.toHaveProperty('displayHeaderFooter')
    expect(pdfCalls[0]).not.toHaveProperty('headerTemplate')
    expect(pdfCalls[0]).not.toHaveProperty('footerTemplate')
  })

  it('把 PDF 字节写到给定路径并返回 done', async () => {
    const { target } = stubTarget({
      pdf: async () => new Uint8Array([37, 80, 68, 70]),
    })
    const writeFile = vi.fn(async () => {})

    const result = await printToPdf(target, '/tmp/故事.pdf', { writeFile })

    expect(writeFile).toHaveBeenCalledWith('/tmp/故事.pdf', new Uint8Array([37, 80, 68, 70]))
    expect(result).toEqual({ status: 'done', filePath: '/tmp/故事.pdf' })
  })

  it('printToPDF 真实失败 → E_PRINT_IO，且不写文件', async () => {
    const { target } = stubTarget({
      pdf: async () => {
        throw new Error('printer exploded')
      },
    })
    const writeFile = vi.fn(async () => {})

    await expect(printToPdf(target, '/tmp/out.pdf', { writeFile })).rejects.toMatchObject({
      code: 'E_PRINT_IO',
    })
    expect(writeFile).not.toHaveBeenCalled()
  })

  it('写盘失败 → E_PRINT_IO', async () => {
    const { target } = stubTarget()
    const writeFile = async () => {
      throw new Error('disk full')
    }

    await expect(printToPdf(target, '/tmp/out.pdf', { writeFile })).rejects.toMatchObject({
      code: 'E_PRINT_IO',
    })
  })
})

describe('printSystem', () => {
  it('按 spec §8.2 传入系统打印参数，不设置 header/footer', async () => {
    const { target, systemCalls } = stubTarget()

    await printSystem(target)

    expect(systemCalls).toHaveLength(1)
    expect(systemCalls[0]).toEqual({
      silent: false,
      printBackground: true,
      pageSize: 'A4',
      scaleFactor: 100,
      margins: { marginType: 'none' },
    })
    expect(systemCalls[0]).not.toHaveProperty('header')
    expect(systemCalls[0]).not.toHaveProperty('footer')
    expect(systemCalls[0]).not.toHaveProperty('deviceName')
    expect(systemCalls[0]).not.toHaveProperty('copies')
    expect(systemCalls[0]).not.toHaveProperty('duplexMode')
  })

  it('用户取消（success=false, failureReason=cancelled）→ cancelled，不抛错', async () => {
    const { target } = stubTarget({
      system: () => ({ success: false, failureReason: 'cancelled' }),
    })

    await expect(printSystem(target)).resolves.toEqual({
      status: 'cancelled',
    } satisfies PrintRunResult)
  })

  it('真实失败（failureReason=failed）→ E_PRINT_IO', async () => {
    const { target } = stubTarget({
      system: () => ({ success: false, failureReason: 'failed' }),
    })

    await expect(printSystem(target)).rejects.toMatchObject({ code: 'E_PRINT_IO' })
  })

  it('print 同步抛错 → E_PRINT_IO', async () => {
    const target: PrintTarget = {
      webContents: {
        printToPDF: async () => new Uint8Array(),
        print: () => {
          throw new Error('no such printer')
        },
      },
    }

    await expect(printSystem(target)).rejects.toMatchObject({ code: 'E_PRINT_IO' })
  })
})
