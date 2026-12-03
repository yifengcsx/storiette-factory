import { createServer, type IncomingHttpHeaders, type ServerResponse } from 'node:http'
import { afterEach, describe, expect, it } from 'vitest'
import type { ImageTestRequest } from '@core/contracts/ports'
import type { Logger, LogLevel } from '@core/logging/logger'
import {
  DEFAULT_IMAGE_BASE_URL,
  DEFAULT_POLL_INTERVAL_MS,
  DEFAULT_TIMEOUT_MS,
  createImageClient,
} from './image-client'

const API_KEY = 'sk-test-key-image-001'
const PNG_BYTES = new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0xde, 0xad])

interface RecordedRequest {
  method: string
  path: string
  headers: IncomingHttpHeaders
  body: string
}

interface StubServer {
  baseUrl: string
  requests: RecordedRequest[]
  close(): Promise<void>
}

type StubHandler = (request: RecordedRequest, response: ServerResponse) => void

async function startStub(handler: StubHandler): Promise<StubServer> {
  const requests: RecordedRequest[] = []
  const server = createServer((request, response) => {
    const chunks: Buffer[] = []
    request.on('data', (chunk: Buffer) => chunks.push(chunk))
    request.on('end', () => {
      const recorded: RecordedRequest = {
        method: request.method ?? '',
        path: request.url ?? '',
        headers: request.headers,
        body: Buffer.concat(chunks).toString('utf8'),
      }
      requests.push(recorded)
      handler(recorded, response)
    })
  })
  await new Promise<void>((resolve) => {
    server.listen(0, '127.0.0.1', resolve)
  })
  const address = server.address()
  if (address === null || typeof address === 'string') {
    throw new Error('stub server failed to bind')
  }
  return {
    baseUrl: `http://127.0.0.1:${address.port}`,
    requests,
    close: () =>
      new Promise<void>((resolve) => {
        server.close(() => resolve())
        server.closeAllConnections()
      }),
  }
}

function sendJson(response: ServerResponse, status: number, payload: unknown): void {
  const body = JSON.stringify(payload)
  response.writeHead(status, { 'content-type': 'application/json' })
  response.end(body)
}

function sendBytes(
  response: ServerResponse,
  status: number,
  contentType: string,
  bytes: Uint8Array,
): void {
  response.writeHead(status, { 'content-type': contentType })
  response.end(Buffer.from(bytes))
}

const servers: StubServer[] = []

async function stub(handler: StubHandler): Promise<StubServer> {
  const server = await startStub(handler)
  servers.push(server)
  return server
}

afterEach(async () => {
  await Promise.all(servers.splice(0).map((server) => server.close()))
})

function taskSucceeded(imageUrl: string): unknown {
  return {
    output: {
      task_status: 'SUCCEEDED',
      choices: [{ message: { content: [{ image: imageUrl }] } }],
    },
  }
}

interface RecordedLog {
  level: LogLevel
  event: string
  context?: unknown
}

function createRecordingLogger(): {
  logger: Logger
  entries: RecordedLog[]
  dump: () => string
} {
  const entries: RecordedLog[] = []
  const record =
    (level: LogLevel) =>
    (event: string, context?: Record<string, unknown>): void => {
      entries.push({ level, event, context })
    }
  return {
    logger: {
      debug: record('debug'),
      info: record('info'),
      warn: record('warn'),
      error: record('error'),
    },
    entries,
    dump: () => entries.map((entry) => JSON.stringify(entry)).join('\n'),
  }
}

describe('DashScope 图像客户端', () => {
  it('按约定形状提交任务、轮询并从 choices 路径下载原始字节', async () => {
    const server = await stub((request, response) => {
      if (
        request.method === 'POST' &&
        request.path === '/api/v1/services/aigc/image-generation/generation'
      ) {
        sendJson(response, 200, { output: { task_id: 'task-1' }, request_id: 'req-1' })
        return
      }
      if (request.method === 'GET' && request.path === '/api/v1/tasks/task-1') {
        const imageUrl = `http://${request.headers.host}/files/out.png?Signature=top-secret-signature`
        sendJson(response, 200, taskSucceeded(imageUrl))
        return
      }
      if (request.method === 'GET' && request.path.startsWith('/files/out.png')) {
        sendBytes(response, 200, 'image/png', PNG_BYTES)
        return
      }
      sendJson(response, 404, { code: 'NotFound', message: 'unexpected' })
    })

    const client = createImageClient({ baseUrl: `${server.baseUrl}/api/v1`, sleep: async () => {} })
    const result = await client.generateOne({ prompt: '一只围着红围巾的小狐狸', apiKey: API_KEY })

    const submit = server.requests.find((request) => request.method === 'POST')
    expect(submit).toBeDefined()
    expect(submit?.path).toBe('/api/v1/services/aigc/image-generation/generation')
    expect(submit?.headers.authorization).toBe(`Bearer ${API_KEY}`)
    expect(submit?.headers['content-type']).toBe('application/json')
    expect(submit?.headers['x-dashscope-async']).toBe('enable')

    const body = JSON.parse(submit?.body ?? '{}')
    expect(body).toEqual({
      model: 'wan2.7-image',
      input: {
        messages: [{ role: 'user', content: [{ text: '一只围着红围巾的小狐狸' }] }],
      },
      parameters: { size: '2048*1536', n: 1, watermark: false, thinking_mode: false },
    })
    expect(body.parameters.seed).toBeUndefined()
    expect(body.parameters.negative_prompt).toBeUndefined()
    expect(body.input.images).toBeUndefined()

    const polls = server.requests.filter((request) => request.path.startsWith('/api/v1/tasks/'))
    expect(polls.map((request) => request.path)).toEqual(['/api/v1/tasks/task-1'])

    const downloads = server.requests.filter((request) => request.path.startsWith('/files/'))
    expect(downloads).toHaveLength(1)

    expect(result.ext).toBe('png')
    expect(result.mime).toBe('image/png')
    expect(Buffer.from(result.bytes).equals(Buffer.from(PNG_BYTES))).toBe(true)
  })

  it('默认参数固定为官方 Base URL、3 秒轮询与 120 秒超时', () => {
    expect(DEFAULT_IMAGE_BASE_URL).toBe('https://dashscope.aliyuncs.com/api/v1')
    expect(DEFAULT_POLL_INTERVAL_MS).toBe(3000)
    expect(DEFAULT_TIMEOUT_MS).toBe(120000)
  })

  it('按 3 秒间隔轮询 PENDING/RUNNING，成功后从 choices 路径取 URL', async () => {
    const sleeps: Array<{ ms: number; signal?: AbortSignal }> = []
    const controller = new AbortController()
    let pollCount = 0
    const server = await stub((request, response) => {
      if (request.method === 'POST') {
        sendJson(response, 200, { output: { task_id: 'task-2' } })
        return
      }
      if (request.path === '/api/v1/tasks/task-2') {
        pollCount += 1
        if (pollCount === 1) {
          sendJson(response, 200, { output: { task_status: 'PENDING' } })
          return
        }
        if (pollCount === 2) {
          sendJson(response, 200, { output: { task_status: 'RUNNING' } })
          return
        }
        sendJson(response, 200, taskSucceeded(`http://${request.headers.host}/files/poll.png`))
        return
      }
      if (request.path === '/files/poll.png') {
        sendBytes(response, 200, 'image/png', PNG_BYTES)
        return
      }
      sendJson(response, 404, { code: 'NotFound' })
    })

    const client = createImageClient({
      baseUrl: `${server.baseUrl}/api/v1/`,
      sleep: async (ms, signal) => {
        sleeps.push({ ms, signal })
      },
    })
    const result = await client.generateOne({
      prompt: '月光下的森林',
      apiKey: API_KEY,
      signal: controller.signal,
    })

    expect(pollCount).toBe(3)
    expect(sleeps).toEqual([
      { ms: 3000, signal: controller.signal },
      { ms: 3000, signal: controller.signal },
    ])
    const pollRequests = server.requests.filter((request) =>
      request.path.startsWith('/api/v1/tasks/'),
    )
    expect(pollRequests).toHaveLength(3)
    for (const request of pollRequests) {
      expect(request.headers.authorization).toBe(`Bearer ${API_KEY}`)
    }
    expect(result.ext).toBe('png')
  })

  it('任务 FAILED 时立即失败，带脱敏 code/message 摘要且不自动重试', async () => {
    const server = await stub((request, response) => {
      if (request.method === 'POST') {
        sendJson(response, 200, { output: { task_id: 'task-failed' } })
        return
      }
      if (request.path === '/api/v1/tasks/task-failed') {
        sendJson(response, 200, {
          output: {
            task_status: 'FAILED',
            code: 'DataInspectionFailed',
            message: '输入或输出含敏感内容',
          },
        })
        return
      }
      sendJson(response, 404, { code: 'NotFound' })
    })

    const client = createImageClient({ baseUrl: `${server.baseUrl}/api/v1`, sleep: async () => {} })
    await expect(
      client.generateOne({ prompt: '不合规的画面', apiKey: API_KEY }),
    ).rejects.toMatchObject({
      code: 'E_ILLUSTRATION_FAILED',
      message: expect.stringContaining('DataInspectionFailed'),
    })
    expect(server.requests.filter((request) => request.method === 'POST')).toHaveLength(1)
    expect(
      server.requests.filter((request) => request.path.startsWith('/api/v1/tasks/')),
    ).toHaveLength(1)
    expect(server.requests.filter((request) => request.path.startsWith('/files/'))).toHaveLength(0)
  })

  it('任务 CANCELED 时立即失败且不下载', async () => {
    const server = await stub((request, response) => {
      if (request.method === 'POST') {
        sendJson(response, 200, { output: { task_id: 'task-canceled' } })
        return
      }
      if (request.path === '/api/v1/tasks/task-canceled') {
        sendJson(response, 200, { output: { task_status: 'CANCELED' } })
        return
      }
      sendJson(response, 404, { code: 'NotFound' })
    })

    const client = createImageClient({ baseUrl: `${server.baseUrl}/api/v1`, sleep: async () => {} })
    await expect(client.generateOne({ prompt: '一片云', apiKey: API_KEY })).rejects.toMatchObject({
      code: 'E_ILLUSTRATION_FAILED',
      message: expect.stringContaining('取消'),
    })
    expect(server.requests.filter((request) => request.path.startsWith('/files/'))).toHaveLength(0)
  })

  it('提交参数错误返回失败，带提供方 code 摘要且不重试', async () => {
    const server = await stub((_request, response) => {
      sendJson(response, 400, {
        code: 'InvalidParameter',
        message: 'size is invalid',
        request_id: 'req-bad',
      })
    })

    const client = createImageClient({ baseUrl: `${server.baseUrl}/api/v1`, sleep: async () => {} })
    await expect(client.generateOne({ prompt: '一片云', apiKey: API_KEY })).rejects.toMatchObject({
      code: 'E_ILLUSTRATION_FAILED',
      message: expect.stringContaining('InvalidParameter'),
    })
    expect(server.requests.filter((request) => request.method === 'POST')).toHaveLength(1)
  })

  it('提交 429 时按 1s、2s 退避，两次后成功', async () => {
    const sleeps: number[] = []
    let postCount = 0
    const server = await stub((request, response) => {
      if (request.method === 'POST') {
        postCount += 1
        if (postCount <= 2) {
          sendJson(response, 429, { code: 'Throttling.RateQuota', message: 'rate limited' })
          return
        }
        sendJson(response, 200, { output: { task_id: 'task-retry' } })
        return
      }
      if (request.path === '/api/v1/tasks/task-retry') {
        sendJson(response, 200, taskSucceeded(`http://${request.headers.host}/files/retry.png`))
        return
      }
      sendBytes(response, 200, 'image/png', PNG_BYTES)
    })

    const client = createImageClient({
      baseUrl: `${server.baseUrl}/api/v1`,
      sleep: async (ms) => {
        sleeps.push(ms)
      },
    })
    const result = await client.generateOne({ prompt: '一片云', apiKey: API_KEY })

    expect(postCount).toBe(3)
    expect(sleeps).toEqual([1000, 2000])
    expect(result.ext).toBe('png')
  })

  it('提交连续 429 三次后失败，不无限重试', async () => {
    const sleeps: number[] = []
    const server = await stub((_request, response) => {
      sendJson(response, 429, { code: 'Throttling.RateQuota', message: 'rate limited' })
    })

    const client = createImageClient({
      baseUrl: `${server.baseUrl}/api/v1`,
      sleep: async (ms) => {
        sleeps.push(ms)
      },
    })
    await expect(client.generateOne({ prompt: '一片云', apiKey: API_KEY })).rejects.toMatchObject({
      code: 'E_ILLUSTRATION_FAILED',
      message: expect.stringContaining('请求过多'),
    })
    expect(server.requests.filter((request) => request.method === 'POST')).toHaveLength(3)
    expect(sleeps).toEqual([1000, 2000])
  })

  it('轮询 429 退避一次后继续轮询', async () => {
    const sleeps: number[] = []
    let pollCount = 0
    const server = await stub((request, response) => {
      if (request.method === 'POST') {
        sendJson(response, 200, { output: { task_id: 'task-poll-429' } })
        return
      }
      if (request.path === '/api/v1/tasks/task-poll-429') {
        pollCount += 1
        if (pollCount === 1) {
          sendJson(response, 429, { code: 'Throttling.RateQuota' })
          return
        }
        sendJson(response, 200, taskSucceeded(`http://${request.headers.host}/files/poll-429.png`))
        return
      }
      sendBytes(response, 200, 'image/png', PNG_BYTES)
    })

    const client = createImageClient({
      baseUrl: `${server.baseUrl}/api/v1`,
      sleep: async (ms) => {
        sleeps.push(ms)
      },
    })
    const result = await client.generateOne({ prompt: '一片云', apiKey: API_KEY })

    expect(pollCount).toBe(2)
    expect(sleeps).toEqual([1000])
    expect(result.ext).toBe('png')
  })

  it('其他 5xx 错误不自动重试', async () => {
    const server = await stub((_request, response) => {
      sendJson(response, 503, { code: 'ServiceUnavailable', message: 'try later' })
    })

    const client = createImageClient({ baseUrl: `${server.baseUrl}/api/v1`, sleep: async () => {} })
    await expect(client.generateOne({ prompt: '一片云', apiKey: API_KEY })).rejects.toMatchObject({
      code: 'E_ILLUSTRATION_FAILED',
    })
    expect(server.requests.filter((request) => request.method === 'POST')).toHaveLength(1)
  })

  it('提交超时不自动重发，抛失败并提示结果不确定', async () => {
    const server = await stub((_request, response) => {
      setTimeout(() => {
        if (!response.writableEnded) {
          sendJson(response, 200, { output: { task_id: 'too-late' } })
        }
      }, 150)
    })

    const client = createImageClient({
      baseUrl: `${server.baseUrl}/api/v1`,
      sleep: async () => {},
      timeoutMs: 30,
    })
    await expect(client.generateOne({ prompt: '一片云', apiKey: API_KEY })).rejects.toMatchObject({
      code: 'E_ILLUSTRATION_FAILED',
      message: expect.stringMatching(/超时|不确定/),
    })
    expect(server.requests.filter((request) => request.method === 'POST')).toHaveLength(1)
  })

  it('轮询总时长超过超时后失败', async () => {
    let pollCount = 0
    const server = await stub((request, response) => {
      if (request.method === 'POST') {
        sendJson(response, 200, { output: { task_id: 'task-slow' } })
        return
      }
      if (request.path === '/api/v1/tasks/task-slow') {
        pollCount += 1
        sendJson(response, 200, { output: { task_status: 'RUNNING' } })
        return
      }
      sendJson(response, 404, { code: 'NotFound' })
    })

    const client = createImageClient({
      baseUrl: `${server.baseUrl}/api/v1`,
      sleep: (ms) => new Promise((resolve) => setTimeout(resolve, ms)),
      pollIntervalMs: 10,
      timeoutMs: 40,
    })
    await expect(client.generateOne({ prompt: '一片云', apiKey: API_KEY })).rejects.toMatchObject({
      code: 'E_ILLUSTRATION_FAILED',
      message: expect.stringContaining('超时'),
    })
    expect(pollCount).toBeGreaterThanOrEqual(2)
  })

  it('网络错误映射为脱敏的失败信息', async () => {
    const client = createImageClient({
      baseUrl: 'http://127.0.0.1:1/api/v1',
      sleep: async () => {},
      timeoutMs: 200,
    })
    await expect(client.generateOne({ prompt: '一片云', apiKey: API_KEY })).rejects.toMatchObject({
      code: 'E_ILLUSTRATION_FAILED',
      message: expect.stringContaining('网络'),
    })
  })

  it('下载失败在同一尝试内重试一次后成功', async () => {
    let downloads = 0
    const server = await stub((request, response) => {
      if (request.method === 'POST') {
        sendJson(response, 200, { output: { task_id: 'task-flaky' } })
        return
      }
      if (request.path === '/api/v1/tasks/task-flaky') {
        sendJson(response, 200, taskSucceeded(`http://${request.headers.host}/files/flaky.png`))
        return
      }
      if (request.path === '/files/flaky.png') {
        downloads += 1
        if (downloads === 1) {
          sendJson(response, 500, { code: 'DownloadFailed' })
          return
        }
        sendBytes(response, 200, 'image/png', PNG_BYTES)
        return
      }
      sendJson(response, 404, { code: 'NotFound' })
    })

    const client = createImageClient({ baseUrl: `${server.baseUrl}/api/v1`, sleep: async () => {} })
    const result = await client.generateOne({ prompt: '一片云', apiKey: API_KEY })

    expect(downloads).toBe(2)
    expect(result.ext).toBe('png')
  })

  it('下载连续失败两次后该张失败', async () => {
    const server = await stub((request, response) => {
      if (request.method === 'POST') {
        sendJson(response, 200, { output: { task_id: 'task-broken' } })
        return
      }
      if (request.path === '/api/v1/tasks/task-broken') {
        sendJson(response, 200, taskSucceeded(`http://${request.headers.host}/files/broken.png`))
        return
      }
      if (request.path === '/files/broken.png') {
        sendJson(response, 404, { code: 'NotFound' })
        return
      }
      sendJson(response, 404, { code: 'NotFound' })
    })

    const client = createImageClient({ baseUrl: `${server.baseUrl}/api/v1`, sleep: async () => {} })
    await expect(client.generateOne({ prompt: '一片云', apiKey: API_KEY })).rejects.toMatchObject({
      code: 'E_ILLUSTRATION_FAILED',
    })
    expect(server.requests.filter((request) => request.path === '/files/broken.png')).toHaveLength(
      2,
    )
  })

  it.each([
    ['image/png; charset=binary', 'png', 'image/png'],
    ['image/jpeg', 'jpg', 'image/jpeg'],
    ['image/webp; charset=utf-8', 'webp', 'image/webp'],
    ['application/octet-stream', 'png', 'image/png'],
    [undefined, 'png', 'image/png'],
  ] as const)('按 content-type「%s」映射扩展名与 MIME', async (contentType, ext, mime) => {
    const server = await stub((request, response) => {
      if (request.method === 'POST') {
        sendJson(response, 200, { output: { task_id: 'task-mime' } })
        return
      }
      if (request.path === '/api/v1/tasks/task-mime') {
        sendJson(response, 200, taskSucceeded(`http://${request.headers.host}/files/mime`))
        return
      }
      if (request.path === '/files/mime') {
        if (contentType === undefined) {
          response.writeHead(200)
          response.end(Buffer.from(PNG_BYTES))
          return
        }
        sendBytes(response, 200, contentType, PNG_BYTES)
        return
      }
      sendJson(response, 404, { code: 'NotFound' })
    })

    const client = createImageClient({ baseUrl: `${server.baseUrl}/api/v1`, sleep: async () => {} })
    const result = await client.generateOne({ prompt: '一片云', apiKey: API_KEY })
    expect(result.ext).toBe(ext)
    expect(result.mime).toBe(mime)
    expect(Buffer.from(result.bytes).equals(Buffer.from(PNG_BYTES))).toBe(true)
  })

  it('外部取消发生在提交前时不发请求', async () => {
    const server = await stub((_request, response) => {
      sendJson(response, 500, { code: 'ShouldNotHappen' })
    })
    const controller = new AbortController()
    controller.abort()

    const client = createImageClient({ baseUrl: `${server.baseUrl}/api/v1`, sleep: async () => {} })
    await expect(
      client.generateOne({ prompt: '一片云', apiKey: API_KEY, signal: controller.signal }),
    ).rejects.toMatchObject({ code: 'E_CANCELLED' })
    expect(server.requests).toHaveLength(0)
  })

  it('外部取消发生在轮询期间时停止轮询且不下载', async () => {
    const controller = new AbortController()
    const server = await stub((request, response) => {
      if (request.method === 'POST') {
        sendJson(response, 200, { output: { task_id: 'task-abort-poll' } })
        return
      }
      if (request.path === '/api/v1/tasks/task-abort-poll') {
        sendJson(response, 200, { output: { task_status: 'RUNNING' } })
        return
      }
      sendJson(response, 404, { code: 'NotFound' })
    })

    const client = createImageClient({
      baseUrl: `${server.baseUrl}/api/v1`,
      sleep: async () => {
        controller.abort()
      },
    })
    await expect(
      client.generateOne({ prompt: '一片云', apiKey: API_KEY, signal: controller.signal }),
    ).rejects.toMatchObject({ code: 'E_CANCELLED' })
    expect(
      server.requests.filter((request) => request.path.startsWith('/api/v1/tasks/')),
    ).toHaveLength(1)
    expect(server.requests.filter((request) => request.path.startsWith('/files/'))).toHaveLength(0)
  })

  it('外部取消发生在下载期间时中止下载且不重试', async () => {
    const controller = new AbortController()
    let downloads = 0
    const server = await stub((request, response) => {
      if (request.method === 'POST') {
        sendJson(response, 200, { output: { task_id: 'task-abort-download' } })
        return
      }
      if (request.path === '/api/v1/tasks/task-abort-download') {
        sendJson(response, 200, taskSucceeded(`http://${request.headers.host}/files/slow.png`))
        return
      }
      if (request.path === '/files/slow.png') {
        downloads += 1
        controller.abort()
        return
      }
      sendJson(response, 404, { code: 'NotFound' })
    })

    const client = createImageClient({ baseUrl: `${server.baseUrl}/api/v1`, sleep: async () => {} })
    await expect(
      client.generateOne({ prompt: '一片云', apiKey: API_KEY, signal: controller.signal }),
    ).rejects.toMatchObject({ code: 'E_CANCELLED' })
    expect(downloads).toBe(1)
  })

  it('外部取消发生在下载响应体读取期间时中止且不重试', async () => {
    const controller = new AbortController()
    let downloads = 0
    const server = await stub((request, response) => {
      if (request.method === 'POST') {
        sendJson(response, 200, { output: { task_id: 'task-abort-body' } })
        return
      }
      if (request.path === '/api/v1/tasks/task-abort-body') {
        sendJson(response, 200, taskSucceeded(`http://${request.headers.host}/files/stream.png`))
        return
      }
      if (request.path === '/files/stream.png') {
        downloads += 1
        response.writeHead(200, { 'content-type': 'image/png' })
        response.write(Buffer.from(PNG_BYTES.slice(0, 4)))
        setTimeout(() => controller.abort(), 10)
        return
      }
      sendJson(response, 404, { code: 'NotFound' })
    })

    const client = createImageClient({ baseUrl: `${server.baseUrl}/api/v1`, sleep: async () => {} })
    await expect(
      client.generateOne({ prompt: '一片云', apiKey: API_KEY, signal: controller.signal }),
    ).rejects.toMatchObject({ code: 'E_CANCELLED' })
    expect(downloads).toBe(1)
  }, 2000)

  it('testImage 成功不把测试图 URL 留给 retryDownload', async () => {
    let submitCount = 0
    const server = await stub((request, response) => {
      if (request.method === 'POST') {
        submitCount += 1
        sendJson(response, 200, {
          output: { task_id: submitCount === 1 ? 'task-connect' : 'task-real' },
        })
        return
      }
      if (request.path === '/api/v1/tasks/task-connect') {
        sendJson(response, 200, taskSucceeded(`http://${request.headers.host}/files/connect.png`))
        return
      }
      if (request.path === '/api/v1/tasks/task-real') {
        sendJson(response, 200, taskSucceeded(`http://${request.headers.host}/files/real.png`))
        return
      }
      if (request.path === '/files/connect.png' || request.path === '/files/real.png') {
        sendBytes(response, 200, 'image/png', PNG_BYTES)
        return
      }
      sendJson(response, 404, { code: 'NotFound' })
    })

    const client = createImageClient({ baseUrl: `${server.baseUrl}/api/v1`, sleep: async () => {} })
    const tested = await client.testImage({ apiKey: API_KEY, acknowledgeCost: true })
    const generated = await client.retryDownload({ prompt: '一片云', apiKey: API_KEY })

    expect(tested.ok).toBe(true)
    expect(generated.ext).toBe('png')
    expect(submitCount).toBe(2)
    expect(server.requests.filter((request) => request.path === '/files/connect.png')).toHaveLength(
      0,
    )
  })

  it('retryDownload 优先复用上次成功 URL，不重新提交任务', async () => {
    let downloads = 0
    const server = await stub((request, response) => {
      if (request.method === 'POST') {
        sendJson(response, 200, { output: { task_id: 'task-reuse' } })
        return
      }
      if (request.path === '/api/v1/tasks/task-reuse') {
        sendJson(response, 200, taskSucceeded(`http://${request.headers.host}/files/reuse.png`))
        return
      }
      if (request.path === '/files/reuse.png') {
        downloads += 1
        sendBytes(response, 200, 'image/png', PNG_BYTES)
        return
      }
      sendJson(response, 404, { code: 'NotFound' })
    })

    const client = createImageClient({ baseUrl: `${server.baseUrl}/api/v1`, sleep: async () => {} })
    await client.generateOne({ prompt: '一片云', apiKey: API_KEY })
    const retried = await client.retryDownload({ prompt: '一片云', apiKey: API_KEY })

    expect(retried.ext).toBe('png')
    expect(server.requests.filter((request) => request.method === 'POST')).toHaveLength(1)
    expect(downloads).toBe(2)
  })

  it('retryDownload 遇到下载服务端错误时不重新提交，避免重复计费', async () => {
    let downloads = 0
    const server = await stub((request, response) => {
      if (request.method === 'POST') {
        sendJson(response, 200, { output: { task_id: 'task-transient' } })
        return
      }
      if (request.path === '/api/v1/tasks/task-transient') {
        sendJson(response, 200, taskSucceeded(`http://${request.headers.host}/files/transient.png`))
        return
      }
      if (request.path === '/files/transient.png') {
        downloads += 1
        sendJson(response, 500, { code: 'InternalError' })
        return
      }
      sendJson(response, 404, { code: 'NotFound' })
    })

    const client = createImageClient({ baseUrl: `${server.baseUrl}/api/v1`, sleep: async () => {} })
    await expect(client.generateOne({ prompt: '一片云', apiKey: API_KEY })).rejects.toMatchObject({
      code: 'E_ILLUSTRATION_FAILED',
    })
    await expect(client.retryDownload({ prompt: '一片云', apiKey: API_KEY })).rejects.toMatchObject(
      { code: 'E_ILLUSTRATION_FAILED' },
    )

    expect(downloads).toBe(4)
    expect(server.requests.filter((request) => request.method === 'POST')).toHaveLength(1)
  })

  it('retryDownload 在 URL 失效后重新提交并下载新图', async () => {
    const newBytes = new Uint8Array([1, 2, 3, 4, 5])
    let submitCount = 0
    let expiredDownloads = 0
    const server = await stub((request, response) => {
      if (request.method === 'POST') {
        submitCount += 1
        sendJson(response, 200, {
          output: { task_id: submitCount === 1 ? 'task-old' : 'task-new' },
        })
        return
      }
      if (request.path === '/api/v1/tasks/task-old') {
        sendJson(response, 200, taskSucceeded(`http://${request.headers.host}/files/expired.png`))
        return
      }
      if (request.path === '/api/v1/tasks/task-new') {
        sendJson(response, 200, taskSucceeded(`http://${request.headers.host}/files/fresh.png`))
        return
      }
      if (request.path === '/files/expired.png') {
        expiredDownloads += 1
        if (expiredDownloads === 1) {
          sendBytes(response, 200, 'image/png', PNG_BYTES)
          return
        }
        sendJson(response, 403, { code: 'AccessDenied' })
        return
      }
      if (request.path === '/files/fresh.png') {
        sendBytes(response, 200, 'image/png', newBytes)
        return
      }
      sendJson(response, 404, { code: 'NotFound' })
    })

    const client = createImageClient({ baseUrl: `${server.baseUrl}/api/v1`, sleep: async () => {} })
    await client.generateOne({ prompt: '一片云', apiKey: API_KEY })
    const retried = await client.retryDownload({ prompt: '一片云', apiKey: API_KEY })

    expect(server.requests.filter((request) => request.path === '/files/expired.png')).toHaveLength(
      3,
    )
    expect(submitCount).toBe(2)
    expect(Buffer.from(retried.bytes).equals(Buffer.from(newBytes))).toBe(true)
  })

  it('并行场景按 retryKey 隔离 URL：重试场景 A 只下载 A 的 URL', async () => {
    const bytesA = new Uint8Array([0xaa, 0x01, 0x02])
    let aDone = false
    let aAvailable = false
    let downloadsA = 0
    let downloadsB = 0
    let submitCount = 0
    const server = await stub((request, response) => {
      if (request.method === 'POST') {
        submitCount += 1
        const body = JSON.parse(request.body) as {
          input?: { messages?: Array<{ content?: Array<{ text?: string }> }> }
        }
        const prompt = body.input?.messages?.[0]?.content?.[0]?.text ?? ''
        sendJson(response, 200, {
          output: { task_id: prompt.includes('场景A') ? 'task-a' : 'task-b' },
        })
        return
      }
      if (request.path === '/api/v1/tasks/task-a') {
        aDone = true
        sendJson(response, 200, taskSucceeded(`http://${request.headers.host}/files/a.png`))
        return
      }
      if (request.path === '/api/v1/tasks/task-b') {
        // B 在 A 成功之后才成功，确保旧实现的全局「最近 URL」会指向 B。
        if (!aDone) {
          sendJson(response, 200, { output: { task_status: 'RUNNING' } })
          return
        }
        sendJson(response, 200, taskSucceeded(`http://${request.headers.host}/files/b.png`))
        return
      }
      if (request.path === '/files/a.png') {
        downloadsA += 1
        if (!aAvailable) {
          sendJson(response, 500, { code: 'DownloadFailed' })
          return
        }
        sendBytes(response, 200, 'image/png', bytesA)
        return
      }
      if (request.path === '/files/b.png') {
        downloadsB += 1
        sendJson(response, 502, { code: 'DownloadFailed' })
        return
      }
      sendJson(response, 404, { code: 'NotFound' })
    })

    const client = createImageClient({ baseUrl: `${server.baseUrl}/api/v1`, sleep: async () => {} })
    const settled = await Promise.allSettled([
      client.generateOne({ prompt: '场景A', apiKey: API_KEY, retryKey: 'gen-1:0' }),
      client.generateOne({ prompt: '场景B', apiKey: API_KEY, retryKey: 'gen-1:1' }),
    ])
    expect(settled.map((result) => result.status)).toEqual(['rejected', 'rejected'])
    expect(submitCount).toBe(2)
    expect(downloadsA).toBe(2)
    expect(downloadsB).toBe(2)

    aAvailable = true
    const retried = await client.retryDownload({
      prompt: '场景A',
      apiKey: API_KEY,
      retryKey: 'gen-1:0',
    })

    expect(Buffer.from(retried.bytes).equals(Buffer.from(bytesA))).toBe(true)
    expect(downloadsA).toBe(3)
    expect(downloadsB).toBe(2)
    expect(submitCount).toBe(2)
  })

  it('retryKey 没有自己的 URL 时不借用其它场景的全局 URL，而是重新提交', async () => {
    const bytesA = new Uint8Array([0xaa, 0x10])
    const bytesB = new Uint8Array([0xbb, 0x20])
    let submitCount = 0
    let downloadsA = 0
    const server = await stub((request, response) => {
      if (request.method === 'POST') {
        submitCount += 1
        const body = JSON.parse(request.body) as {
          input?: { messages?: Array<{ content?: Array<{ text?: string }> }> }
        }
        const prompt = body.input?.messages?.[0]?.content?.[0]?.text ?? ''
        sendJson(response, 200, {
          output: { task_id: prompt.includes('场景A') ? 'task-only-a' : 'task-only-b' },
        })
        return
      }
      if (request.path === '/api/v1/tasks/task-only-a') {
        sendJson(response, 200, taskSucceeded(`http://${request.headers.host}/files/only-a.png`))
        return
      }
      if (request.path === '/api/v1/tasks/task-only-b') {
        sendJson(response, 200, taskSucceeded(`http://${request.headers.host}/files/only-b.png`))
        return
      }
      if (request.path === '/files/only-a.png') {
        downloadsA += 1
        sendBytes(response, 200, 'image/png', bytesA)
        return
      }
      if (request.path === '/files/only-b.png') {
        sendBytes(response, 200, 'image/png', bytesB)
        return
      }
      sendJson(response, 404, { code: 'NotFound' })
    })

    const client = createImageClient({ baseUrl: `${server.baseUrl}/api/v1`, sleep: async () => {} })
    await client.generateOne({ prompt: '场景A', apiKey: API_KEY, retryKey: 'gen-4:0' })
    const retried = await client.retryDownload({
      prompt: '场景B',
      apiKey: API_KEY,
      retryKey: 'gen-4:1',
    })

    expect(submitCount).toBe(2)
    expect(downloadsA).toBe(1)
    expect(Buffer.from(retried.bytes).equals(Buffer.from(bytesB))).toBe(true)
  })

  it('retryKey 的下载遇瞬时 5xx：手动重试抛错且不增加提交次数', async () => {
    let downloads = 0
    const server = await stub((request, response) => {
      if (request.method === 'POST') {
        sendJson(response, 200, { output: { task_id: 'task-key-transient' } })
        return
      }
      if (request.path === '/api/v1/tasks/task-key-transient') {
        sendJson(response, 200, taskSucceeded(`http://${request.headers.host}/files/transient.png`))
        return
      }
      if (request.path === '/files/transient.png') {
        downloads += 1
        sendJson(response, 503, { code: 'ServiceUnavailable' })
        return
      }
      sendJson(response, 404, { code: 'NotFound' })
    })

    const client = createImageClient({ baseUrl: `${server.baseUrl}/api/v1`, sleep: async () => {} })
    await expect(
      client.generateOne({ prompt: '一片云', apiKey: API_KEY, retryKey: 'gen-2:3' }),
    ).rejects.toMatchObject({ code: 'E_ILLUSTRATION_FAILED' })
    await expect(
      client.retryDownload({ prompt: '一片云', apiKey: API_KEY, retryKey: 'gen-2:3' }),
    ).rejects.toMatchObject({ code: 'E_ILLUSTRATION_FAILED' })

    expect(downloads).toBe(4)
    expect(server.requests.filter((request) => request.method === 'POST')).toHaveLength(1)
  })

  it('retryKey 的 URL 明确失效（403）时客户端重提一次并记录新 URL', async () => {
    const newBytes = new Uint8Array([9, 8, 7])
    let submitCount = 0
    let expiredDownloads = 0
    const server = await stub((request, response) => {
      if (request.method === 'POST') {
        submitCount += 1
        sendJson(response, 200, {
          output: { task_id: submitCount === 1 ? 'task-key-old' : 'task-key-new' },
        })
        return
      }
      if (request.path === '/api/v1/tasks/task-key-old') {
        sendJson(response, 200, taskSucceeded(`http://${request.headers.host}/files/old.png`))
        return
      }
      if (request.path === '/api/v1/tasks/task-key-new') {
        sendJson(response, 200, taskSucceeded(`http://${request.headers.host}/files/new.png`))
        return
      }
      if (request.path === '/files/old.png') {
        expiredDownloads += 1
        if (expiredDownloads === 1) {
          sendBytes(response, 200, 'image/png', PNG_BYTES)
          return
        }
        sendJson(response, 403, { code: 'AccessDenied' })
        return
      }
      if (request.path === '/files/new.png') {
        sendBytes(response, 200, 'image/png', newBytes)
        return
      }
      sendJson(response, 404, { code: 'NotFound' })
    })

    const client = createImageClient({ baseUrl: `${server.baseUrl}/api/v1`, sleep: async () => {} })
    await client.generateOne({ prompt: '一片云', apiKey: API_KEY, retryKey: 'gen-3:1' })
    const retried = await client.retryDownload({
      prompt: '一片云',
      apiKey: API_KEY,
      retryKey: 'gen-3:1',
    })

    expect(submitCount).toBe(2)
    expect(Buffer.from(retried.bytes).equals(Buffer.from(newBytes))).toBe(true)
  })

  it('外部取消发生在提交期间时中止请求且不重发', async () => {
    const controller = new AbortController()
    const server = await stub((_request, _response) => {
      controller.abort()
    })

    const client = createImageClient({ baseUrl: `${server.baseUrl}/api/v1`, sleep: async () => {} })
    await expect(
      client.generateOne({ prompt: '一片云', apiKey: API_KEY, signal: controller.signal }),
    ).rejects.toMatchObject({ code: 'E_CANCELLED' })
    expect(server.requests).toHaveLength(1)
  })

  it('retryDownload 允许调用方传入上次 URL 直接重试下载', async () => {
    const server = await stub((request, response) => {
      if (request.path === '/files/explicit.png') {
        sendBytes(response, 200, 'image/webp', PNG_BYTES)
        return
      }
      sendJson(response, 404, { code: 'NotFound' })
    })

    const client = createImageClient({ baseUrl: `${server.baseUrl}/api/v1`, sleep: async () => {} })
    const result = await client.retryDownload({
      prompt: '一片云',
      apiKey: API_KEY,
      url: `http://${new URL(server.baseUrl).host}/files/explicit.png`,
    })

    expect(result.ext).toBe('webp')
    expect(server.requests.filter((request) => request.method === 'POST')).toHaveLength(0)
  })

  it('testImage 缺 acknowledgeCost 抛 E_INVALID_INPUT 且不发请求', async () => {
    const server = await stub((_request, response) => {
      sendJson(response, 500, { code: 'ShouldNotHappen' })
    })
    const client = createImageClient({ baseUrl: `${server.baseUrl}/api/v1`, sleep: async () => {} })

    await expect(
      client.testImage({ apiKey: API_KEY } as unknown as ImageTestRequest),
    ).rejects.toMatchObject({ code: 'E_INVALID_INPUT' })
    expect(server.requests).toHaveLength(0)
  })

  it('testImage 只提交 1 张 768×768 并验证任务成功，不下载', async () => {
    const server = await stub((request, response) => {
      if (request.method === 'POST') {
        sendJson(response, 200, { output: { task_id: 'task-test-image' } })
        return
      }
      if (request.path === '/api/v1/tasks/task-test-image') {
        sendJson(response, 200, taskSucceeded(`http://${request.headers.host}/files/test.png`))
        return
      }
      sendJson(response, 404, { code: 'NotFound' })
    })

    const client = createImageClient({ baseUrl: `${server.baseUrl}/api/v1`, sleep: async () => {} })
    const result = await client.testImage({ apiKey: API_KEY, acknowledgeCost: true })

    expect(result.ok).toBe(true)
    expect(typeof result.latencyMs).toBe('number')
    expect(result.latencyMs).toBeGreaterThanOrEqual(0)

    const submits = server.requests.filter((request) => request.method === 'POST')
    expect(submits).toHaveLength(1)
    const body = JSON.parse(submits[0]?.body ?? '{}')
    expect(body.model).toBe('wan2.7-image')
    expect(body.parameters).toEqual({
      size: '768*768',
      n: 1,
      watermark: false,
      thinking_mode: false,
    })
    expect(body.input.messages[0].content[0].text.length).toBeGreaterThan(0)
    expect(server.requests.filter((request) => request.path.startsWith('/files/'))).toHaveLength(0)
  })

  it('testImage 提示词为中性/人类示例，不把动物外观写死', async () => {
    const server = await stub((request, response) => {
      if (request.method === 'POST') {
        sendJson(response, 200, { output: { task_id: 'task-test-image-human' } })
        return
      }
      if (request.path === '/api/v1/tasks/task-test-image-human') {
        sendJson(response, 200, taskSucceeded(`http://${request.headers.host}/files/test.png`))
        return
      }
      sendJson(response, 404, { code: 'NotFound' })
    })

    const client = createImageClient({ baseUrl: `${server.baseUrl}/api/v1`, sleep: async () => {} })
    await client.testImage({ apiKey: API_KEY, acknowledgeCost: true })

    const submits = server.requests.filter((request) => request.method === 'POST')
    const body = JSON.parse(submits[0]?.body ?? '{}')
    const prompt: string = body.input.messages[0].content[0].text

    // v1.1 票 17：测试连接先验证人类主角的绘本风，动物外观不再是默认。
    expect(prompt).toContain('儿童绘本水彩插画')
    expect(prompt).toContain('小孩')
    expect(prompt).not.toContain('小松鼠')
  })

  it('testImage 任务失败返回 ok:false 与脱敏消息，不抛异常', async () => {
    const server = await stub((request, response) => {
      if (request.method === 'POST') {
        sendJson(response, 200, { output: { task_id: 'task-test-failed' } })
        return
      }
      if (request.path === '/api/v1/tasks/task-test-failed') {
        sendJson(response, 200, {
          output: {
            task_status: 'FAILED',
            code: 'DataInspectionFailed',
            message: '输入或输出含敏感内容',
          },
        })
        return
      }
      sendJson(response, 404, { code: 'NotFound' })
    })

    const client = createImageClient({ baseUrl: `${server.baseUrl}/api/v1`, sleep: async () => {} })
    const result = await client.testImage({ apiKey: API_KEY, acknowledgeCost: true })

    expect(result.ok).toBe(false)
    expect(result.message).toContain('DataInspectionFailed')
    expect(result.latencyMs).toBeGreaterThanOrEqual(0)
  })

  it('testImage 网络错误返回 ok:false 而不抛异常', async () => {
    const client = createImageClient({
      baseUrl: 'http://127.0.0.1:1/api/v1',
      sleep: async () => {},
      timeoutMs: 200,
    })
    const result = await client.testImage({ apiKey: API_KEY, acknowledgeCost: true })

    expect(result.ok).toBe(false)
    expect(result.message).toContain('网络')
  })

  it('成功路径日志不含密钥与完整签名 URL', async () => {
    const { logger, dump } = createRecordingLogger()
    const server = await stub((request, response) => {
      if (request.method === 'POST') {
        sendJson(response, 200, { output: { task_id: 'task-log-ok' } })
        return
      }
      if (request.path === '/api/v1/tasks/task-log-ok') {
        sendJson(
          response,
          200,
          taskSucceeded(
            `http://${request.headers.host}/files/secret.png?Signature=top-secret-signature`,
          ),
        )
        return
      }
      sendBytes(response, 200, 'image/png', PNG_BYTES)
    })

    const client = createImageClient({
      baseUrl: `${server.baseUrl}/api/v1`,
      sleep: async () => {},
      logger,
    })
    await client.generateOne({ prompt: '一片云', apiKey: API_KEY })

    const output = dump()
    expect(output).not.toContain(API_KEY)
    expect(output).not.toContain('top-secret-signature')
    expect(output).not.toContain('/files/secret.png')
    expect(output).toContain('task-log-ok')
  })

  it('失败路径的错误与日志不含密钥或提供方消息中的签名 URL', async () => {
    const { logger, dump } = createRecordingLogger()
    const signedUrl = 'https://oss.example.com/out.png?Signature=leaked-signature'
    const server = await stub((request, response) => {
      if (request.method === 'POST') {
        sendJson(response, 200, { output: { task_id: 'task-log-failed' } })
        return
      }
      if (request.path === '/api/v1/tasks/task-log-failed') {
        sendJson(response, 200, {
          output: {
            task_status: 'FAILED',
            code: 'DataInspectionFailed',
            message: `包含敏感内容，参考 ${signedUrl}`,
          },
        })
        return
      }
      sendJson(response, 404, { code: 'NotFound' })
    })

    const client = createImageClient({
      baseUrl: `${server.baseUrl}/api/v1`,
      sleep: async () => {},
      logger,
    })
    let caught: unknown
    try {
      await client.generateOne({ prompt: '一片云', apiKey: API_KEY })
    } catch (error) {
      caught = error
    }

    const errorMessage = (caught as { message?: string } | undefined)?.message ?? ''
    expect(errorMessage).toContain('DataInspectionFailed')
    expect(errorMessage).not.toContain('leaked-signature')
    expect(errorMessage).not.toContain('https://')

    const output = dump()
    expect(output).not.toContain(API_KEY)
    expect(output).not.toContain('leaked-signature')
    expect(output).not.toContain(signedUrl)
  })
})
