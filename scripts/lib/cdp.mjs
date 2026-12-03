// 冒烟脚本共用的极简 CDP 客户端：轮询等待、连接调试端口、页面求值。
//
// 五个 *-smoke 脚本此前各自复制同一份实现；集中到这里避免行为漂移。
// 只依赖 Node 22+ 的全局 WebSocket 与 fetch，不引入第三方依赖。

/** 轮询直到 condition 返回真值；超时抛出带最后错误的中文文案。 */
export async function waitFor(condition, timeoutMs, label, intervalMs = 100) {
  const deadline = Date.now() + timeoutMs
  let lastError = null
  while (Date.now() < deadline) {
    try {
      const value = await condition()
      if (value) {
        return value
      }
    } catch (error) {
      lastError = error
    }
    await new Promise((resolve) => setTimeout(resolve, intervalMs))
  }
  throw new Error(
    `等待超时：${label}${lastError === null ? '' : `（最后错误：${lastError.message}）`}`,
  )
}

/** 连接页面 WebSocket，返回 `{ send, close }`；无超时，由调用方配合 waitFor 使用。 */
export function connectCdp(webSocketUrl) {
  return new Promise((resolve, reject) => {
    const socket = new WebSocket(webSocketUrl)
    const pending = new Map()
    let nextId = 1

    const send = (method, params = {}) =>
      new Promise((resolveCall, rejectCall) => {
        const id = nextId
        nextId += 1
        pending.set(id, { resolve: resolveCall, reject: rejectCall })
        socket.send(JSON.stringify({ id, method, params }))
      })

    socket.addEventListener('open', () => resolve({ send, close: () => socket.close() }))
    socket.addEventListener('error', () => reject(new Error('CDP WebSocket 连接失败')))
    socket.addEventListener('message', (event) => {
      const message = JSON.parse(event.data)
      const call = pending.get(message.id)
      if (call === undefined) {
        return
      }
      pending.delete(message.id)
      if (message.error !== undefined) {
        call.reject(new Error(message.error.message))
      } else {
        call.resolve(message.result)
      }
    })
  })
}

/** `Runtime.evaluate` 并返回 JSON 值；页面异常转换为可读错误。 */
export async function evaluate(cdp, expression) {
  const response = await cdp.send('Runtime.evaluate', {
    expression,
    awaitPromise: true,
    returnByValue: true,
  })
  if (response.exceptionDetails !== undefined) {
    throw new Error(`页面求值异常：${response.exceptionDetails.text ?? 'unknown'}`)
  }
  return response.result.value
}
