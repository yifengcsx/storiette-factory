import http from 'node:http'
import type { AddressInfo } from 'node:net'
import type { IncomingMessage, ServerResponse } from 'node:http'
import { readImageFixture } from './image-fixture'
import {
  ageBandFromUserMessage,
  buildStory,
  seedMainTagFromUserMessage,
  type StoryJson,
  type StoryVariant,
} from './story-fixture'

/**
 * 本地 stub 服务：同端口模拟 OpenAI 兼容文本接口与 DashScope 图像异步任务
 * （31 号票，DT17）。
 *
 * - 文本：`POST …/chat/completions`，返回故事 JSON；`textDelayMs` 用来让
 *   「正在创作…」与「正在自检…」在界面上可见。故事主标签从用户消息的
 *   创作种子里提取，确保随机惊喜能通过主标签一致性硬校验。
 * - 图像：提交返回 task_id；轮询默认「首个任务先 RUNNING 后 SUCCEEDED」
 *   覆盖一次真实轮询，其余任务立即 SUCCEEDED 以加速；图片端点返回
 *   `tests/fixtures` 里的小 PNG。
 * - 请求日志留在内存，测试用请求次数/形状/请求体断言，不依赖日志文本。
 *
 * 自动化绝不访问真实 AI；stub 只监听 127.0.0.1 的随机端口。
 */

const STORY_SEED_MARKER = '创作种子（必须使用）：'
const TEST_TEXT_PROMPT = '请只回复：ok'

export interface RecordedRequest {
  method: string
  path: string
  body: string
}

export interface RecordedTextRequest {
  model: string
  authorization: string | null
  /** `role: 'system'` 的消息（v1.1 提示词版本可由它断言）。 */
  systemMessage: string
  userMessage: string
  isStoryRequest: boolean
}

export interface RecordedImageSubmit {
  taskId: string
  authorization: string | null
  model: string | null
  prompt: string | null
  size: string | null
  n: number | null
  watermark: boolean | null
  thinkingMode: boolean | null
}

export interface RecordedTaskPoll {
  taskId: string
  status: string
}

export type ImagePollPlan = 'first-task-poll-once' | 'all-immediate'

/** 故事请求行为：合法 JSON / 不可修复的非法 JSON / HTTP 500。 */
export type StoryTextBehavior = 'ok' | 'invalid-json' | 'http-500'

/** 按提示词片段注入的提交失败（HTTP 500），`times` 为该片段剩余失败次数。 */
export interface ImageFailureRule {
  promptIncludes: string
  times: number
}

export interface StubOptions {
  textDelayMs?: number
  imagePollPlan?: ImagePollPlan
  /**
   * 故事请求行为队列（32 号票）：按次序消费，最后一项重复；默认 `['ok']`。
   * 校验失败测试用两次 `invalid-json`；HTTP 失败测试用 `http-500`。
   */
  storyTextPlan?: StoryTextBehavior[]
  /** 非故事请求（测试连接）的 HTTP 状态；默认 200。 */
  testTextStatus?: number
  /** 故事 JSON 的插图数量；默认 2，跳过路径用 3。 */
  storySceneCount?: 2 | 3
  /** 命中提示词片段的图像提交直接 500，用于重试/跳过路径。 */
  imageFailures?: ImageFailureRule[]
  /** 命中提示词片段的图像任务一直 RUNNING，用于取消路径。 */
  imageHold?: string[]
}

export interface RecordedImageAttempt {
  prompt: string | null
  failed: boolean
}

export interface StubServer {
  origin: string
  /** 文本接口 Base URL（normalizeBaseUrl 会再拼 `/chat/completions`）。 */
  textBaseUrl: string
  /** 图像接口 Base URL（经 `STORIETTE_IMAGE_BASE_URL` 注入 main）。 */
  imageBaseUrl: string
  requests: RecordedRequest[]
  textRequests: RecordedTextRequest[]
  imageSubmits: RecordedImageSubmit[]
  /** 每次提交尝试（含失败），用于断言重试次数与失败注入生效。 */
  imageAttempts: RecordedImageAttempt[]
  taskPolls: RecordedTaskPoll[]
  imageDownloads: string[]
  stories: StoryJson[]
  configure(options: Partial<StubOptions>): void
  close(): Promise<void>
}

interface TaskPlan {
  plan: ImagePollPlan
  /** 命中 `imageHold` 的片段；轮询时动态判定，便于测试中途释放。 */
  holdMarker: string | null
  polls: number
}

export async function startStubServer(options: StubOptions = {}): Promise<StubServer> {
  let textDelayMs = options.textDelayMs ?? 0
  let imagePollPlan = options.imagePollPlan ?? 'first-task-poll-once'
  let storyTextPlan: StoryTextBehavior[] = [...(options.storyTextPlan ?? ['ok'])]
  let testTextStatus = options.testTextStatus ?? 200
  let storySceneCount = options.storySceneCount ?? 2
  let imageFailures: ImageFailureRule[] = (options.imageFailures ?? []).map((rule) => ({ ...rule }))
  let imageHold: string[] = [...(options.imageHold ?? [])]
  const requests: RecordedRequest[] = []
  const textRequests: RecordedTextRequest[] = []
  const imageSubmits: RecordedImageSubmit[] = []
  const imageAttempts: RecordedImageAttempt[] = []
  const taskPolls: RecordedTaskPoll[] = []
  const imageDownloads: string[] = []
  const stories: StoryJson[] = []
  const tasks = new Map<string, TaskPlan>()
  let nextTaskId = 1
  let storyRequestCount = 0
  let origin = ''

  const server = http.createServer((request, response) => {
    void handle(request, response)
  })

  async function handle(request: IncomingMessage, response: ServerResponse): Promise<void> {
    const method = request.method ?? 'GET'
    const url = new URL(request.url ?? '/', 'http://127.0.0.1')
    const body = await readBody(request)
    requests.push({ method, path: url.pathname, body })

    if (method === 'POST' && url.pathname.endsWith('/chat/completions')) {
      await handleText(body, request, response)
      return
    }
    if (method === 'POST' && url.pathname.endsWith('/services/aigc/image-generation/generation')) {
      handleImageSubmit(body, request, response)
      return
    }
    if (method === 'GET' && url.pathname.includes('/tasks/')) {
      handleTaskPoll(url.pathname, response)
      return
    }
    if (method === 'GET' && url.pathname.startsWith('/images/')) {
      imageDownloads.push(url.pathname)
      response.writeHead(200, {
        'Content-Type': 'image/png',
        'Content-Length': String(readImageFixture().byteLength),
      })
      response.end(readImageFixture())
      return
    }

    response.writeHead(404, { 'Content-Type': 'application/json' })
    response.end(JSON.stringify({ error: 'not-found', path: url.pathname }))
  }

  async function handleText(
    body: string,
    request: IncomingMessage,
    response: ServerResponse,
  ): Promise<void> {
    const payload = safeJson(body) as {
      model?: unknown
      messages?: Array<{ role?: unknown; content?: unknown }>
    }
    const model = typeof payload?.model === 'string' ? payload.model : ''
    const userMessage =
      payload?.messages
        ?.filter((message) => message.role === 'user')
        .map((message) => (typeof message.content === 'string' ? message.content : ''))
        .join('\n') ?? ''
    const systemMessage =
      payload?.messages
        ?.filter((message) => message.role === 'system')
        .map((message) => (typeof message.content === 'string' ? message.content : ''))
        .join('\n') ?? ''
    const isStoryRequest = userMessage.includes(STORY_SEED_MARKER) || userMessage.includes('模式：')
    textRequests.push({
      model,
      authorization: headerValue(request, 'authorization'),
      systemMessage,
      userMessage,
      isStoryRequest,
    })

    if (textDelayMs > 0) {
      await delay(textDelayMs)
    }

    if (!isStoryRequest) {
      if (testTextStatus !== 200) {
        respondJson(response, testTextStatus, {
          error: { code: 'stub-test-failure', message: '测试连接失败（stub）' },
        })
        return
      }
      respondJson(response, 200, {
        choices: [{ message: { content: userMessage === TEST_TEXT_PROMPT ? 'ok' : 'ok' } }],
      })
      return
    }

    const behavior = storyTextPlan[Math.min(storyRequestCount, storyTextPlan.length - 1)] ?? 'ok'
    storyRequestCount += 1
    if (behavior === 'http-500') {
      respondJson(response, 500, {
        error: { code: 'stub-text-failure', message: '文本服务暂时不可用（stub）' },
      })
      return
    }
    if (behavior === 'invalid-json') {
      respondJson(response, 200, {
        choices: [{ message: { content: '{"title":"不完整的故事"}' } }],
      })
      return
    }

    const storyRequestIndex = textRequests.filter((entry) => entry.isStoryRequest).length - 1
    const variant: StoryVariant = storyRequestIndex === 0 ? 'original' : 'regenerate'
    const mainTag = seedMainTagFromUserMessage(userMessage) ?? '勇气'
    const ageBand = ageBandFromUserMessage(userMessage) ?? '6-7'
    const story = buildStory({ mainTag, variant, sceneCount: storySceneCount, ageBand })
    stories.push(story)
    respondJson(response, 200, {
      choices: [{ message: { content: JSON.stringify(story) } }],
    })
  }

  function handleImageSubmit(
    body: string,
    request: IncomingMessage,
    response: ServerResponse,
  ): void {
    const payload = safeJson(body) as {
      model?: unknown
      input?: { messages?: Array<{ content?: Array<{ text?: unknown }> }> }
      parameters?: Record<string, unknown>
    }
    const prompt =
      typeof payload?.input?.messages?.[0]?.content?.[0]?.text === 'string'
        ? payload.input.messages[0].content[0].text
        : null
    const failure = imageFailures.find(
      (rule) => rule.times > 0 && prompt !== null && prompt.includes(rule.promptIncludes),
    )
    imageAttempts.push({ prompt, failed: failure !== undefined })
    if (failure !== undefined) {
      failure.times -= 1
      respondJson(response, 500, {
        error: { code: 'stub-image-failure', message: '图像服务暂时不可用（stub）' },
      })
      return
    }

    const taskId = `task-${nextTaskId}`
    nextTaskId += 1
    const plan: ImagePollPlan =
      imagePollPlan === 'first-task-poll-once' && imageSubmits.length === 0
        ? 'first-task-poll-once'
        : 'all-immediate'
    const holdMarker =
      imageHold.find((marker) => prompt !== null && prompt.includes(marker)) ?? null
    tasks.set(taskId, { plan, holdMarker, polls: 0 })
    const parameters = payload?.parameters ?? {}
    imageSubmits.push({
      taskId,
      authorization: headerValue(request, 'authorization'),
      model: typeof payload?.model === 'string' ? payload.model : null,
      prompt,
      size: typeof parameters.size === 'string' ? parameters.size : null,
      n: typeof parameters.n === 'number' ? parameters.n : null,
      watermark: typeof parameters.watermark === 'boolean' ? parameters.watermark : null,
      thinkingMode: typeof parameters.thinking_mode === 'boolean' ? parameters.thinking_mode : null,
    })
    respondJson(response, 200, { output: { task_id: taskId, task_status: 'PENDING' } })
  }

  function handleTaskPoll(pathname: string, response: ServerResponse): void {
    const taskId = decodeURIComponent(pathname.slice(pathname.lastIndexOf('/') + 1))
    const task = tasks.get(taskId)
    if (task === undefined) {
      respondJson(response, 404, { code: 'task-not-found', message: taskId })
      return
    }
    task.polls += 1
    const held = task.holdMarker !== null && imageHold.includes(task.holdMarker)
    const succeeded = !held && (task.plan === 'all-immediate' || task.polls >= 2)
    const status = held ? 'RUNNING' : succeeded ? 'SUCCEEDED' : 'RUNNING'
    taskPolls.push({ taskId, status })

    if (!succeeded) {
      respondJson(response, 200, { output: { task_id: taskId, task_status: status } })
      return
    }

    const imageUrl = `${origin}/images/${encodeURIComponent(taskId)}.png`
    respondJson(response, 200, {
      output: {
        task_id: taskId,
        task_status: status,
        choices: [{ message: { content: [{ image: imageUrl }] } }],
      },
    })
  }

  function respondJson(response: ServerResponse, status: number, payload: unknown): void {
    const text = JSON.stringify(payload)
    response.writeHead(status, {
      'Content-Type': 'application/json',
      'Content-Length': String(Buffer.byteLength(text)),
    })
    response.end(text)
  }

  await new Promise<void>((resolve, reject) => {
    server.once('error', reject)
    server.listen(0, '127.0.0.1', () => {
      server.off('error', reject)
      resolve()
    })
  })

  const address = server.address() as AddressInfo
  origin = `http://127.0.0.1:${address.port}`

  return {
    origin,
    textBaseUrl: `${origin}/v1`,
    imageBaseUrl: `${origin}/api/v1`,
    requests,
    textRequests,
    imageSubmits,
    imageAttempts,
    taskPolls,
    imageDownloads,
    stories,
    configure(next) {
      if (next.textDelayMs !== undefined) {
        textDelayMs = next.textDelayMs
      }
      if (next.imagePollPlan !== undefined) {
        imagePollPlan = next.imagePollPlan
      }
      if (next.storyTextPlan !== undefined) {
        storyTextPlan = [...next.storyTextPlan]
      }
      if (next.testTextStatus !== undefined) {
        testTextStatus = next.testTextStatus
      }
      if (next.storySceneCount !== undefined) {
        storySceneCount = next.storySceneCount
      }
      if (next.imageFailures !== undefined) {
        imageFailures = next.imageFailures.map((rule) => ({ ...rule }))
      }
      if (next.imageHold !== undefined) {
        imageHold = [...next.imageHold]
      }
    },
    close: () =>
      new Promise<void>((resolve, reject) => {
        server.close((error) => (error === undefined || error === null ? resolve() : reject(error)))
      }),
  }
}

function readBody(request: IncomingMessage): Promise<string> {
  return new Promise((resolve, reject) => {
    const chunks: Buffer[] = []
    request.on('data', (chunk: Buffer) => chunks.push(chunk))
    request.on('end', () => resolve(Buffer.concat(chunks).toString('utf8')))
    request.on('error', reject)
  })
}

function headerValue(request: IncomingMessage, name: string): string | null {
  const value = request.headers[name]
  if (Array.isArray(value)) {
    return value[0] ?? null
  }
  return value ?? null
}

function safeJson(text: string): unknown {
  try {
    return JSON.parse(text)
  } catch {
    return null
  }
}

function delay(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms))
}
