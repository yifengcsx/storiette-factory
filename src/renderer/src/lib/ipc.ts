import type { ErrorCode, IpcResult, ServiceError } from '@core/contracts'

/**
 * renderer 本地的 `ServiceError` 表现：错误跨 contextBridge 时只传
 * `{ code, message, details }` 的 envelope，由这里还原成可 throw 的 Error。
 */
export class IpcCallError extends Error implements ServiceError {
  readonly code: ErrorCode
  readonly details?: unknown

  constructor(error: ServiceError) {
    super(error.message)
    this.name = 'IpcCallError'
    this.code = error.code
    if (error.details !== undefined) {
      this.details = error.details
    }
  }
}

/**
 * 解包 `IpcResult<T>`：成功返回 data，失败抛出本地 `ServiceError`。
 *
 * 用法：`const stories = await call(() => window.storiette.listStories({}))`。
 */
export async function call<T>(run: () => Promise<IpcResult<T>>): Promise<T> {
  const result = await run()
  if (result.ok) {
    return result.data
  }
  throw new IpcCallError(result.error)
}
