import { createServer } from 'node:http'
import type { IncomingMessage, ServerResponse } from 'node:http'
import type { AddressInfo } from 'node:net'
import { afterEach, describe, expect, it } from 'vitest'
import type { ServiceError } from '@core/contracts/errors'
import { DEFAULT_TEXT_TIMEOUT_MS, createTextClient, normalizeBaseUrl } from './text-client'

const API_KEY = 'sk-test-fake-9af68d5b'

const MESSAGES = [
  { role: 'system' as const, content: '你是儿童故事创作宪法' },
  { role: 'user' as const, content: '写一个关于蜗牛的故事' },
]

/** spec §5.1 的四类 Base URL 边界 + 非法协议。 */
describe('normalizeBaseUrl', () => {
  it('API 根不带尾斜杠时拼接 /chat/completions', () => {
    expect(normalizeBaseUrl('https://api.example.com/v1')).toBe(
      'https://api.example.com/v1/chat/completions',
    )
  })

  it('API 根带尾斜杠时只补一次 /chat/completions', () => {
    expect(normalizeBaseUrl('https://api.example.com/v1/')).toBe(
      'https://api.example.com/v1/chat/completions',
    )
  })

  it('已以 /chat/completions 结尾时原样返回', () => {
    expect(normalizeBaseUrl('https://api.example.com/v1/chat/completions')).toBe(
      'https://api.example.com/v1/chat/completions',
    )
  })

  it('裸域名补成根路径下的 /chat/completions', () => {
    expect(normalizeBaseUrl('http://localhost:8123')).toBe('http://localhost:8123/chat/completions')
  })

  it.each(['ftp://api.example.com/v1', 'file:///tmp/api', 'api.example.com/v1', ''])(
    '非 http/https 或不可解析的地址返回 E_INVALID_INPUT：%s',
    (raw) => {
      const error = catchSync(() => normalizeBaseUrl(raw))

      expect(error.code).toBe('E_INVALID_INPUT')
      expect(error.message).toMatch(/[^\x00-\x7F]/)
    },
  )

  it('带查询串或锚点的地址不静默丢弃，返回 E_INVALID_INPUT', () => {
    expect(catchSync(() => normalizeBaseUrl('https://api.example.com/v1?x=1')).code).toBe(
      'E_INVALID_INPUT',
    )
    expect(catchSync(() => normalizeBaseUrl('https://api.example.com/v1#frag')).code).toBe(
      'E_INVALID_INPUT',
    )
  })
})

describe('TextClient.complete 请求契约', () => {
  it('向 <baseUrl>/chat/completions 发 POST，返回 choices[0].message.content', async () => {
    const stub = await startStub(
      jsonResponse(200, { choices: [{ message: { content: '慢慢爬的小蜗牛' } }] }),
    )

    const content = await createTextClient().complete({
      baseUrl: stub.baseUrl,
      apiKey: API_KEY,
      model: 'deepseek-v4-flash',
      messages: MESSAGES,
    })

    expect(content).toBe('慢慢爬的小蜗牛')
    expect(stub.requests).toHaveLength(1)
    const [request] = stub.requests
    expect(request.method).toBe('POST')
    expect(request.url).toBe('/v1/chat/completions')
    expect(request.headers['content-type']).toBe('application/json')
    expect(request.headers.authorization).toBe(`Bearer ${API_KEY}`)
  })

  it('请求体恰为 model 与 messages，不含任何可选参数', async () => {
    const stub = await startStub(jsonResponse(200, { choices: [{ message: { content: '好' } }] }))

    await createTextClient().complete({
      baseUrl: stub.baseUrl,
      apiKey: API_KEY,
      model: 'deepseek-v4-flash',
      messages: MESSAGES,
    })

    const body = JSON.parse(stub.requests[0].body) as Record<string, unknown>
    expect(Object.keys(body).sort()).toEqual(['messages', 'model'])
    expect(body).toEqual({ model: 'deepseek-v4-flash', messages: MESSAGES })
    for (const forbidden of ['response_format', 'seed', 'temperature', 'max_tokens', 'stream']) {
      expect(body).not.toHaveProperty(forbidden)
    }
  })
})

describe('TextClient.complete 响应契约', () => {
  it.each([
    ['缺 choices', {}],
    ['choices 为空', { choices: [] }],
    ['缺 message', { choices: [{}] }],
    ['缺 content', { choices: [{ message: {} }] }],
    ['content 非字符串', { choices: [{ message: { content: 42 } }] }],
    ['content 为空串', { choices: [{ message: { content: '' } }] }],
    ['content 全空白', { choices: [{ message: { content: '   ' } }] }],
  ])('%s → E_TEXT_API「文本接口未返回内容」', async (_name, payload) => {
    const stub = await startStub(jsonResponse(200, payload))

    const error = await rejection(createTextClient().complete(requestFor(stub)))

    expect(error.code).toBe('E_TEXT_API')
    expect(error.message).toBe('文本接口未返回内容')
  })

  it('响应不是 JSON → E_TEXT_API「文本接口响应格式异常」', async () => {
    const stub = await startStub((_request, response) => {
      response.writeHead(200, { 'Content-Type': 'text/html' })
      response.end('<html>oops</html>')
    })

    const error = await rejection(createTextClient().complete(requestFor(stub)))

    expect(error.code).toBe('E_TEXT_API')
    expect(error.message).toBe('文本接口响应格式异常')
  })
})

describe('TextClient.complete HTTP 错误映射', () => {
  it.each([
    [401, '鉴权失败'],
    [403, '鉴权失败'],
    [500, '服务错误'],
    [503, '服务错误'],
  ])('%i → E_TEXT_API「%s」并保留状态码，且不自动重试', async (status, message) => {
    const stub = await startStub(jsonResponse(status, { error: { message: 'provider says no' } }))

    const error = await rejection(createTextClient().complete(requestFor(stub)))

    expect(error.code).toBe('E_TEXT_API')
    expect(error.message).toBe(message)
    expect(error.details).toMatchObject({ status })
    expect(stub.requests).toHaveLength(1)
  })

  it('其他状态码的文案与 details 同时保留状态码和提供方摘要', async () => {
    const stub = await startStub((_request, response) => {
      response.writeHead(418, { 'Content-Type': 'text/plain; charset=utf-8' })
      response.end('teapot is shy')
    })

    const error = await rejection(createTextClient().complete(requestFor(stub)))

    expect(error.code).toBe('E_TEXT_API')
    expect(error.message).toBe('请求失败（HTTP 418）：teapot is shy')
    expect(error.details).toEqual({ status: 418, provider: 'teapot is shy' })
  })

  it('提供方摘要截断到 200 字符，消息与 details 一致', async () => {
    const stub = await startStub((_request, response) => {
      response.writeHead(400, { 'Content-Type': 'text/plain; charset=utf-8' })
      response.end('长'.repeat(500))
    })

    const error = await rejection(createTextClient().complete(requestFor(stub)))

    const summary = '长'.repeat(200)
    expect(error.message).toBe(`请求失败（HTTP 400）：${summary}`)
    expect(error.details).toEqual({ status: 400, provider: summary })
  })
})

describe('TextClient.complete 429 退避重试', () => {
  it('首次 429 → 退避 1 秒自动重试一次并返回重试结果', async () => {
    let attempts = 0
    const stub = await startStub((_request, response) => {
      attempts += 1
      if (attempts === 1) {
        response.writeHead(429, { 'Content-Type': 'application/json' })
        response.end(JSON.stringify({ error: { message: 'slow down' } }))
        return
      }
      response.writeHead(200, { 'Content-Type': 'application/json' })
      response.end(JSON.stringify({ choices: [{ message: { content: '重试成功' } }] }))
    })
    const sleeps: number[] = []

    const content = await createTextClient({
      sleep: async (ms) => {
        sleeps.push(ms)
      },
    }).complete(requestFor(stub))

    expect(content).toBe('重试成功')
    expect(stub.requests).toHaveLength(2)
    expect(sleeps).toEqual([1_000])
  })

  it('两次 429 → 只退避一次，第二次错误原样抛出「请求过多」', async () => {
    const stub = await startStub(jsonResponse(429, { error: { message: 'slow down' } }))
    const sleeps: number[] = []

    const error = await rejection(
      createTextClient({
        sleep: async (ms) => {
          sleeps.push(ms)
        },
      }).complete(requestFor(stub)),
    )

    expect(error.code).toBe('E_TEXT_API')
    expect(error.message).toBe('请求过多')
    expect(error.details).toMatchObject({ status: 429 })
    expect(stub.requests).toHaveLength(2)
    expect(sleeps).toEqual([1_000])
  })

  it('退避期间取消 → 立即 E_CANCELLED，不发出第二次请求', async () => {
    const stub = await startStub(jsonResponse(429, { error: { message: 'slow down' } }))
    let releaseSleep!: () => void
    const sleepGate = new Promise<void>((resolve) => {
      releaseSleep = resolve
    })
    let notifySleepStarted!: () => void
    const sleepStarted = new Promise<void>((resolve) => {
      notifySleepStarted = resolve
    })
    const controller = new AbortController()

    const completion = createTextClient({
      sleep: () => {
        notifySleepStarted()
        return sleepGate
      },
    }).complete(requestFor(stub, { signal: controller.signal }))

    await sleepStarted
    controller.abort()
    const error = await rejection(completion)

    expect(error.code).toBe('E_CANCELLED')
    expect(error.message).toBe('请求已取消')
    expect(stub.requests).toHaveLength(1)
    releaseSleep()
  })
})

describe('TextClient.complete 网络、超时与取消', () => {
  it('默认超时为 240 秒（900 字压测后升档）', () => {
    expect(DEFAULT_TEXT_TIMEOUT_MS).toBe(240_000)
  })

  it('连接中断 → E_TEXT_API「网络错误」，不自动重试', async () => {
    const stub = await startStub((_request, response) => {
      response.destroy()
    })

    const error = await rejection(createTextClient().complete(requestFor(stub)))

    expect(error.code).toBe('E_TEXT_API')
    expect(error.message).toBe('网络错误')
    expect(error.details).toEqual({ reason: 'network' })
    expect(stub.requests).toHaveLength(1)
  })

  it('超时使用注入的短超时，文案为「等待超时」并标记 timeout；不自动重试', async () => {
    const stub = await startStub(() => {
      // 故意不响应，等待客户端超时
    })

    const error = await rejection(createTextClient({ timeoutMs: 40 }).complete(requestFor(stub)))

    expect(error.code).toBe('E_TEXT_API')
    expect(error.message).toBe('等待超时')
    expect(error.details).toEqual({ reason: 'timeout', timeoutMs: 40 })
    expect(stub.requests).toHaveLength(1)
  })

  it('外部 AbortSignal 取消 → E_CANCELLED，且请求不再继续', async () => {
    let notifyArrival: (() => void) | undefined
    const arrived = new Promise<void>((resolve) => {
      notifyArrival = resolve
    })
    const stub = await startStub(() => {
      // 收到请求后保持挂起，由测试侧取消
      notifyArrival?.()
    })
    const controller = new AbortController()

    const completion = createTextClient().complete(requestFor(stub, { signal: controller.signal }))
    await arrived
    controller.abort()

    const error = await rejection(completion)

    expect(error.code).toBe('E_CANCELLED')
    expect(error.message).toBe('请求已取消')
  })

  it('signal 已取消时不发出任何请求', async () => {
    const stub = await startStub(jsonResponse(200, { choices: [{ message: { content: '好' } }] }))
    const controller = new AbortController()
    controller.abort()

    const error = await rejection(
      createTextClient().complete(requestFor(stub, { signal: controller.signal })),
    )

    expect(error.code).toBe('E_CANCELLED')
    expect(stub.requests).toHaveLength(0)
  })

  it('失败不做自动重试：5xx 只调用一次', async () => {
    const stub = await startStub(jsonResponse(500, { error: 'boom' }))

    const error = await rejection(createTextClient().complete(requestFor(stub)))

    expect(error.code).toBe('E_TEXT_API')
    expect(stub.requests).toHaveLength(1)
  })
})

describe('TextClient 脱敏与日志', () => {
  it('提供方在错误体回显密钥时，错误消息与 details 不含密钥或 Authorization', async () => {
    const stub = await startStub((_request, response) => {
      response.writeHead(401, { 'Content-Type': 'application/json' })
      response.end(
        JSON.stringify({
          error: { message: `invalid key ${API_KEY}`, header: `Authorization: Bearer ${API_KEY}` },
        }),
      )
    })

    const error = await rejection(createTextClient().complete(requestFor(stub)))

    const serialized = JSON.stringify(error)
    expect(serialized).not.toContain(API_KEY)
    expect(serialized).not.toMatch(/authorization/i)
    expect(serialized).not.toContain('Bearer')
    expect(error.message).toBe('鉴权失败')
  })

  it('提供方回显非 Bearer 的 Authorization 值时同样整段脱敏', async () => {
    const stub = await startStub((_request, response) => {
      response.writeHead(401, { 'Content-Type': 'application/json' })
      response.end(JSON.stringify({ error: 'denied', hint: 'Authorization: topsecret-token-123' }))
    })

    const error = await rejection(createTextClient().complete(requestFor(stub)))

    const serialized = JSON.stringify(error)
    expect(serialized).not.toContain('topsecret-token-123')
    expect(serialized).not.toMatch(/authorization/i)
  })

  it('成功请求的日志只含安全字段，密钥与请求内容零命中', async () => {
    const stub = await startStub(
      jsonResponse(200, { choices: [{ message: { content: '慢慢爬的小蜗牛' } }] }),
    )
    const { logger, calls } = createRecordingLogger()

    await createTextClient({ logger }).complete(requestFor(stub))

    expect(calls.some((call) => call.event === 'ai.text.completed')).toBe(true)
    const serialized = JSON.stringify(calls)
    expect(serialized).not.toContain(API_KEY)
    expect(serialized).not.toMatch(/authorization/i)
    expect(serialized).not.toContain('写一个关于蜗牛的故事')
  })

  it('失败请求的日志不含密钥与完整响应体', async () => {
    const stub = await startStub((_request, response) => {
      response.writeHead(500, { 'Content-Type': 'application/json' })
      response.end(JSON.stringify({ error: `boom ${API_KEY}`, detail: '内部堆栈不算密钥' }))
    })
    const { logger, calls } = createRecordingLogger()

    const error = await rejection(createTextClient({ logger }).complete(requestFor(stub)))

    expect(calls.some((call) => call.event === 'ai.text.failed')).toBe(true)
    const serialized = JSON.stringify(calls)
    expect(serialized).not.toContain(API_KEY)
    expect(serialized).not.toMatch(/authorization/i)
    expect(JSON.stringify(error)).not.toContain(API_KEY)
  })

  it.each([
    [401, 'auth'],
    [403, 'auth'],
    [429, 'rate_limit'],
    [500, 'internal'],
  ])('HTTP %i 的失败日志归因 reason=%s，并保留 status/durationMs', async (status, reason) => {
    const stub = await startStub(jsonResponse(status, { error: { message: 'provider says no' } }))
    const { logger, calls } = createRecordingLogger()

    await rejection(createTextClient({ logger, sleep: async () => {} }).complete(requestFor(stub)))

    const entry = calls.find((call) => call.event === 'ai.text.failed')
    expect(entry?.level).toBe('warn')
    expect(entry?.context).toMatchObject({ reason, status })
    expect(typeof entry?.context?.['durationMs']).toBe('number')
  })

  it('超时的失败日志归因 reason=timeout，且不带状态码', async () => {
    const stub = await startStub(() => {
      // 故意不响应，等待客户端超时
    })
    const { logger, calls } = createRecordingLogger()

    await rejection(
      createTextClient({ logger, timeoutMs: 30, sleep: async () => {} }).complete(requestFor(stub)),
    )

    const entry = calls.find((call) => call.event === 'ai.text.failed')
    expect(entry?.context).toMatchObject({ reason: 'timeout' })
    expect(entry?.context?.['status']).toBeUndefined()
    expect(typeof entry?.context?.['durationMs']).toBe('number')
  })
})

interface StubRequest {
  method: string
  url: string
  headers: IncomingMessage['headers']
  body: string
}

interface StubServer {
  baseUrl: string
  requests: StubRequest[]
  close(): Promise<void>
}

type StubHandler = (request: StubRequest, response: ServerResponse) => void

const openStubs: StubServer[] = []

async function startStub(handler: StubHandler): Promise<StubServer> {
  const requests: StubRequest[] = []
  const server = createServer((incoming, response) => {
    let body = ''
    incoming.setEncoding('utf8')
    incoming.on('data', (chunk: string) => {
      body += chunk
    })
    incoming.on('end', () => {
      const request: StubRequest = {
        method: incoming.method ?? '',
        url: incoming.url ?? '',
        headers: incoming.headers,
        body,
      }
      requests.push(request)
      handler(request, response)
    })
  })
  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve))
  const { port } = server.address() as AddressInfo
  const stub: StubServer = {
    baseUrl: `http://127.0.0.1:${port}/v1`,
    requests,
    close: () =>
      new Promise<void>((resolve, reject) => {
        server.closeAllConnections()
        server.close((error) => (error ? reject(error) : resolve()))
      }),
  }
  openStubs.push(stub)
  return stub
}

function jsonResponse(status: number, payload: unknown): StubHandler {
  return (_request, response) => {
    response.writeHead(status, { 'Content-Type': 'application/json' })
    response.end(JSON.stringify(payload))
  }
}

function requestFor(stub: StubServer, overrides: { signal?: AbortSignal } = {}) {
  return {
    baseUrl: stub.baseUrl,
    apiKey: API_KEY,
    model: 'deepseek-v4-flash',
    messages: MESSAGES,
    ...overrides,
  }
}

async function rejection(promise: Promise<unknown>): Promise<ServiceError> {
  try {
    await promise
  } catch (error) {
    return error as ServiceError
  }
  throw new Error('预期抛出错误，但没有')
}

interface RecordedCall {
  level: string
  event: string
  context?: Record<string, unknown>
}

function createRecordingLogger() {
  const calls: RecordedCall[] = []
  const record =
    (level: string) =>
    (event: string, context?: Record<string, unknown>): void => {
      calls.push({ level, event, context })
    }
  return {
    calls,
    logger: {
      debug: record('debug'),
      info: record('info'),
      warn: record('warn'),
      error: record('error'),
    },
  }
}

afterEach(async () => {
  await Promise.all(openStubs.splice(0).map((stub) => stub.close()))
})

function catchSync(fn: () => unknown): ServiceError {
  try {
    fn()
  } catch (error) {
    return error as ServiceError
  }
  throw new Error('预期抛出错误，但没有')
}
