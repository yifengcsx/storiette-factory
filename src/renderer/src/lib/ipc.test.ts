import { describe, expect, it } from 'vitest'
import type { IpcResult, ServiceError } from '@core/contracts'
import { IpcCallError, call } from './ipc'

function ok<T>(data: T): IpcResult<T> {
  return { ok: true, data }
}

function fail(error: ServiceError): IpcResult<never> {
  return { ok: false, error }
}

describe('call', () => {
  it('成功时解包 IpcResult.data', async () => {
    await expect(call(async () => ok(42))).resolves.toBe(42)
  })

  it('失败时抛出带 code/message/details 的本地错误', async () => {
    const error: ServiceError = {
      code: 'E_NOT_FOUND',
      message: '故事不存在',
      details: { storyId: 'abc' },
    }

    await expect(call(async () => fail(error))).rejects.toMatchObject({
      code: 'E_NOT_FOUND',
      message: '故事不存在',
      details: { storyId: 'abc' },
    })
  })

  it('抛出的是 Error 实例，调用方可按 Error 处理', async () => {
    const pending = call(async () => fail({ code: 'E_DB', message: '数据库读写失败' }))

    await expect(pending).rejects.toBeInstanceOf(Error)
    await expect(pending).rejects.toBeInstanceOf(IpcCallError)
  })
})
