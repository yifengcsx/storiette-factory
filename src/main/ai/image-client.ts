import { ERROR_CODES, serviceError, type ServiceError } from '@core/contracts/errors'
import type {
  GeneratedImage,
  ImageClient,
  ImageGenerationRequest,
  ImageTestRequest,
  RetryImageDownloadRequest,
} from '@core/contracts/ports'
import type { ImageExtension, TestResult } from '@core/contracts/types'
import type { Logger } from '@core/logging/logger'

/** spec §5.2：官方 Base URL；仅测试构建由 main 注入覆盖。 */
export const DEFAULT_IMAGE_BASE_URL = 'https://dashscope.aliyuncs.com/api/v1'
export const DEFAULT_POLL_INTERVAL_MS = 3000
export const DEFAULT_TIMEOUT_MS = 120_000

const IMAGE_MODEL = 'wan2.7-image'
const STANDARD_IMAGE_SIZE = '2048*1536'
const TEST_IMAGE_SIZE = '768*768'
/** 429 退避序列：最多重试 2 次（约 1s、2s）。 */
const BACKOFF_DELAYS_MS = [1000, 2000]

/**
 * 测试连接固定提示词；只验证提交与任务成功，不做风格创作。
 * v1.1 票 17：改成中性/人类示例（与提示词文档的人类视觉锚一致），
 * 不把动物外观写死成默认。参数保持不变。
 */
const TEST_IMAGE_PROMPT =
  '儿童绘本水彩插画，一个穿黄色雨衣的短发小孩蹲在雨后的青石板路上，中景，柔和自然光，低饱和暖色调，大量留白，画面干净，无文字，无水印'

export type SleepFn = (ms: number, signal?: AbortSignal) => Promise<void>

export interface ImageClientOptions {
  baseUrl?: string
  /** 注入睡眠以便测试断言轮询间隔；生产默认 signal 感知的 setTimeout。 */
  sleep?: SleepFn
  /** 单张轮询总超时（从提交成功后计时）与单次请求网络超时。 */
  timeoutMs?: number
  pollIntervalMs?: number
  logger?: Logger
}

/**
 * 兼容导出：`retryDownload` 的请求形状已提升到 contracts 的
 * `RetryImageDownloadRequest`，这里保留旧名避免调用方改 import。
 */
export type RetryDownloadRequest = RetryImageDownloadRequest

export interface DashScopeImageClient extends ImageClient {
  /** 手动重试：先复用该场景上次成功 URL 重新下载，明确失效后再重新提交任务。 */
  retryDownload(request: RetryImageDownloadRequest): Promise<GeneratedImage>
}

const NULL_LOGGER: Logger = {
  debug: () => {},
  info: () => {},
  warn: () => {},
  error: () => {},
}

export function createImageClient(options: ImageClientOptions = {}): DashScopeImageClient {
  const baseUrl = stripTrailingSlash(options.baseUrl ?? DEFAULT_IMAGE_BASE_URL)
  const sleep = options.sleep ?? defaultSleep
  const timeoutMs = options.timeoutMs ?? DEFAULT_TIMEOUT_MS
  const pollIntervalMs = options.pollIntervalMs ?? DEFAULT_POLL_INTERVAL_MS
  const logger = options.logger ?? NULL_LOGGER

  /** 最近一次任务成功返回的签名 URL；只在内存，绝不写盘或写日志。 */
  let lastImageUrl: string | null = null
  /**
   * 场景级 URL：`retryKey`（`${generationId}:${sceneIndex}`）→ 该场景最近成功
   * 任务的签名 URL。并行 2–4 张时各场景互不覆盖；同样只在内存，绝不写盘或写日志。
   */
  const keyedImageUrls = new Map<string, string>()

  const submitTask = async (
    prompt: string,
    apiKey: string,
    size: string,
    signal: AbortSignal | undefined,
  ): Promise<string> => {
    let attempt = 0
    while (true) {
      throwIfAborted(signal)
      const result = await fetchOnce(
        `${baseUrl}/services/aigc/image-generation/generation`,
        {
          method: 'POST',
          headers: {
            Authorization: `Bearer ${apiKey}`,
            'Content-Type': 'application/json',
            'X-DashScope-Async': 'enable',
          },
          body: JSON.stringify(buildRequestBody(prompt, size)),
        },
        timeoutMs,
        signal,
      )
      if (result.kind === 'cancelled') {
        throw cancelled()
      }
      if (result.kind === 'timeout') {
        throw illustrationFailed('提交图像任务超时，结果不确定，请手动重试')
      }
      if (result.kind === 'network') {
        throw illustrationFailed('网络错误，请检查网络连接')
      }
      const payload = await readJson(result.response, result.dispose)
      throwIfAborted(signal)
      if (result.response.status === 429) {
        if (attempt < BACKOFF_DELAYS_MS.length) {
          await waitFor(BACKOFF_DELAYS_MS[attempt] ?? 0, sleep, signal)
          attempt += 1
          continue
        }
        throw illustrationFailed(httpFailureMessage(429, payload))
      }
      if (!result.response.ok) {
        throw illustrationFailed(httpFailureMessage(result.response.status, payload))
      }
      const taskId = asRecord(asRecord(payload)?.output)?.task_id
      if (typeof taskId !== 'string' || taskId.length === 0) {
        throw illustrationFailed(
          appendProvider('图像任务提交响应缺少任务 ID', readProviderFields(payload)),
        )
      }
      logger.info('image.submit', { taskId })
      return taskId
    }
  }

  const fetchTaskPayload = async (
    taskId: string,
    apiKey: string,
    requestTimeoutMs: number,
    signal: AbortSignal | undefined,
  ): Promise<unknown> => {
    let attempt = 0
    while (true) {
      throwIfAborted(signal)
      const result = await fetchOnce(
        `${baseUrl}/tasks/${encodeURIComponent(taskId)}`,
        { method: 'GET', headers: { Authorization: `Bearer ${apiKey}` } },
        requestTimeoutMs,
        signal,
      )
      if (result.kind === 'cancelled') {
        throw cancelled()
      }
      if (result.kind === 'timeout') {
        throw illustrationFailed('图像任务查询超时，请稍后重试', { taskId })
      }
      if (result.kind === 'network') {
        throw illustrationFailed('网络错误，请检查网络连接', { taskId })
      }
      const payload = await readJson(result.response, result.dispose)
      throwIfAborted(signal)
      if (result.response.status === 429) {
        if (attempt < BACKOFF_DELAYS_MS.length) {
          await waitFor(BACKOFF_DELAYS_MS[attempt] ?? 0, sleep, signal)
          attempt += 1
          continue
        }
        throw illustrationFailed(httpFailureMessage(429, payload), { taskId })
      }
      if (!result.response.ok) {
        throw illustrationFailed(httpFailureMessage(result.response.status, payload), { taskId })
      }
      return payload
    }
  }

  const pollTask = async (
    taskId: string,
    apiKey: string,
    signal: AbortSignal | undefined,
    remember: { enabled: boolean; retryKey?: string },
  ): Promise<string> => {
    const deadline = Date.now() + timeoutMs
    while (true) {
      throwIfAborted(signal)
      const remaining = deadline - Date.now()
      if (remaining <= 0) {
        throw illustrationFailed('图像生成超时，请稍后重试', { taskId })
      }
      const payload = await fetchTaskPayload(taskId, apiKey, Math.min(timeoutMs, remaining), signal)
      const output = asRecord(asRecord(payload)?.output)
      const status = output?.task_status
      logger.debug('image.poll', { taskId, status })
      if (status === 'SUCCEEDED') {
        const choices = output?.choices
        const firstChoice = Array.isArray(choices) ? asRecord(choices[0]) : null
        const content = asRecord(firstChoice?.message)?.content
        const firstContent = Array.isArray(content) ? asRecord(content[0]) : null
        const imageUrl = firstContent?.image
        if (typeof imageUrl !== 'string' || imageUrl.length === 0) {
          throw illustrationFailed('图像任务成功但未返回图片地址', { taskId })
        }
        if (remember.enabled) {
          lastImageUrl = imageUrl
          if (remember.retryKey !== undefined) {
            keyedImageUrls.set(remember.retryKey, imageUrl)
          }
        }
        return imageUrl
      }
      if (status === 'FAILED' || status === 'CANCELED') {
        const base = status === 'CANCELED' ? '图像任务已取消' : '图像生成失败'
        throw illustrationFailed(appendProvider(base, readProviderFields(payload)), {
          taskId,
          status,
        })
      }
      if (status !== 'PENDING' && status !== 'RUNNING') {
        throw illustrationFailed('图像任务状态异常', { taskId, status })
      }
      const waitMs = Math.min(pollIntervalMs, deadline - Date.now())
      if (waitMs <= 0) {
        throw illustrationFailed('图像生成超时，请稍后重试', { taskId })
      }
      await waitFor(waitMs, sleep, signal)
    }
  }

  const download = async (
    url: string,
    signal: AbortSignal | undefined,
  ): Promise<GeneratedImage> => {
    let lastStatus: number | null = null
    // 下载失败只在同一尝试内重试 1 次（共 2 次请求）。
    for (let attempt = 0; attempt < 2; attempt += 1) {
      throwIfAborted(signal)
      const result = await fetchOnce(url, { method: 'GET' }, timeoutMs, signal)
      if (result.kind === 'cancelled') {
        throw cancelled()
      }
      if (result.kind !== 'response') {
        continue
      }
      const response = result.response
      if (!response.ok) {
        lastStatus = response.status
        try {
          await response.arrayBuffer()
        } catch {
          // 错误响应体只用于排空连接，解析失败无需上报。
        } finally {
          result.dispose()
        }
        throwIfAborted(signal)
        continue
      }
      let bytes: Uint8Array | null = null
      try {
        bytes = new Uint8Array(await response.arrayBuffer())
      } catch {
        if (signal?.aborted) {
          throw cancelled()
        }
      } finally {
        result.dispose()
      }
      if (bytes === null) {
        continue
      }
      const { ext, mime } = mapContentType(response.headers.get('content-type'))
      logger.info('image.download', { ext, bytes: bytes.byteLength })
      return { bytes, ext, mime }
    }
    throw illustrationFailed(
      lastStatus === null ? '图片下载失败，请重试' : `图片下载失败（HTTP ${lastStatus}）`,
      lastStatus === null ? undefined : { status: lastStatus },
    )
  }

  const generateOne = async (request: ImageGenerationRequest): Promise<GeneratedImage> => {
    throwIfAborted(request.signal)
    const taskId = await submitTask(
      request.prompt,
      request.apiKey,
      STANDARD_IMAGE_SIZE,
      request.signal,
    )
    const imageUrl = await pollTask(taskId, request.apiKey, request.signal, {
      enabled: true,
      retryKey: request.retryKey,
    })
    return download(imageUrl, request.signal)
  }

  const retryDownload = async (request: RetryImageDownloadRequest): Promise<GeneratedImage> => {
    throwIfAborted(request.signal)
    const keyedUrl =
      request.retryKey === undefined ? null : (keyedImageUrls.get(request.retryKey) ?? null)
    // 带 retryKey 时绝不借用全局「最近 URL」：否则会下载到别的场景的图；
    // 没有本场景 URL 就重新提交。全局值只留给未传 key 的旧调用方作兼容。
    const candidate = request.url ?? (request.retryKey === undefined ? lastImageUrl : keyedUrl)
    if (candidate) {
      try {
        return await download(candidate, request.signal)
      } catch (error) {
        // 只有签名 URL 明确失效才重新提交；transient/5xx 交用户再次手动重试，避免重复计费。
        if (isCancelled(error) || !isExpiredUrlError(error)) {
          throw error
        }
        if (request.retryKey !== undefined && keyedUrl !== null && candidate === keyedUrl) {
          keyedImageUrls.delete(request.retryKey)
        }
        if (candidate === lastImageUrl) {
          lastImageUrl = null
        }
      }
    }
    return generateOne(request)
  }

  const testImage = async (request: ImageTestRequest): Promise<TestResult> => {
    if (request.acknowledgeCost !== true) {
      throw serviceError(ERROR_CODES.invalidInput, '测试图像生成需要先确认花费')
    }
    const startedAt = Date.now()
    try {
      const taskId = await submitTask(
        TEST_IMAGE_PROMPT,
        request.apiKey,
        TEST_IMAGE_SIZE,
        request.signal,
      )
      await pollTask(taskId, request.apiKey, request.signal, { enabled: false })
      return { ok: true, latencyMs: Date.now() - startedAt }
    } catch (error) {
      return {
        ok: false,
        latencyMs: Date.now() - startedAt,
        message: sanitizedErrorMessage(error),
      }
    }
  }

  return { generateOne, testImage, retryDownload }
}

interface ProviderFields {
  code?: string
  message?: string
}

function buildRequestBody(prompt: string, size: string): unknown {
  return {
    model: IMAGE_MODEL,
    input: { messages: [{ role: 'user', content: [{ text: prompt }] }] },
    parameters: { size, n: 1, watermark: false, thinking_mode: false },
  }
}

function stripTrailingSlash(value: string): string {
  return value.replace(/\/+$/, '')
}

async function defaultSleep(ms: number, signal?: AbortSignal): Promise<void> {
  if (signal?.aborted) {
    return
  }
  await new Promise<void>((resolve) => {
    const onAbort = (): void => {
      clearTimeout(timer)
      signal?.removeEventListener('abort', onAbort)
      resolve()
    }
    const timer = setTimeout(() => {
      signal?.removeEventListener('abort', onAbort)
      resolve()
    }, ms)
    signal?.addEventListener('abort', onAbort, { once: true })
  })
}

async function waitFor(ms: number, sleep: SleepFn, signal?: AbortSignal): Promise<void> {
  throwIfAborted(signal)
  try {
    await sleep(ms, signal)
  } catch (error) {
    if (signal?.aborted) {
      throw cancelled()
    }
    throw error
  }
  throwIfAborted(signal)
}

type FetchOutcome =
  | { kind: 'response'; response: Response; dispose: () => void }
  | { kind: 'cancelled' }
  | { kind: 'timeout' }
  | { kind: 'network' }

/**
 * 单次 fetch：区分外部取消、网络超时与网络错误，全部走脱敏映射。
 * 取消监听与超时在调用方读完响应体后经 `dispose` 释放，保证流式下载也能被中止。
 */
async function fetchOnce(
  url: string,
  init: Omit<RequestInit, 'signal'>,
  timeoutMs: number,
  signal: AbortSignal | undefined,
): Promise<FetchOutcome> {
  if (signal?.aborted) {
    return { kind: 'cancelled' }
  }
  const controller = new AbortController()
  let timedOut = false
  const timer = setTimeout(() => {
    timedOut = true
    controller.abort()
  }, timeoutMs)
  const onAbort = () => controller.abort()
  signal?.addEventListener('abort', onAbort, { once: true })
  const dispose = (): void => {
    clearTimeout(timer)
    signal?.removeEventListener('abort', onAbort)
  }
  try {
    const response = await fetch(url, { ...init, signal: controller.signal })
    return { kind: 'response', response, dispose }
  } catch {
    dispose()
    if (signal?.aborted) {
      return { kind: 'cancelled' }
    }
    if (timedOut) {
      return { kind: 'timeout' }
    }
    return { kind: 'network' }
  }
}

function throwIfAborted(signal?: AbortSignal): void {
  if (signal?.aborted) {
    throw cancelled()
  }
}

function cancelled(): ServiceError {
  return serviceError(ERROR_CODES.cancelled, '已取消')
}

function isCancelled(error: unknown): boolean {
  return (
    typeof error === 'object' &&
    error !== null &&
    (error as { code?: unknown }).code === ERROR_CODES.cancelled
  )
}

/** 签名 URL 失效的 HTTP 状态；仅这些状态允许 retryDownload 重新提交任务。 */
const EXPIRED_URL_STATUSES: ReadonlySet<number> = new Set([401, 403, 404, 410])

function isExpiredUrlError(error: unknown): boolean {
  if (typeof error !== 'object' || error === null) {
    return false
  }
  const details = (error as { details?: unknown }).details
  if (typeof details !== 'object' || details === null) {
    return false
  }
  const status = (details as { status?: unknown }).status
  return typeof status === 'number' && EXPIRED_URL_STATUSES.has(status)
}

function illustrationFailed(message: string, details?: unknown): ServiceError {
  return serviceError(ERROR_CODES.illustrationFailed, message, details)
}

function sanitizedErrorMessage(error: unknown): string {
  if (
    typeof error === 'object' &&
    error !== null &&
    typeof (error as { message?: unknown }).message === 'string'
  ) {
    return (error as { message: string }).message
  }
  return '图像测试失败，请稍后重试'
}

function mapContentType(value: string | null): { ext: ImageExtension; mime: string } {
  const mime = (value ?? '').split(';')[0]?.trim().toLowerCase() ?? ''
  if (mime === 'image/jpeg') {
    return { ext: 'jpg', mime: 'image/jpeg' }
  }
  if (mime === 'image/webp') {
    return { ext: 'webp', mime: 'image/webp' }
  }
  return { ext: 'png', mime: 'image/png' }
}

async function readJson(response: Response, dispose: () => void): Promise<unknown> {
  try {
    return await response.json()
  } catch {
    return null
  } finally {
    dispose()
  }
}

function asRecord(value: unknown): Record<string, unknown> | null {
  return typeof value === 'object' && value !== null ? (value as Record<string, unknown>) : null
}

function stringField(value: unknown): string | undefined {
  return typeof value === 'string' && value.trim().length > 0 ? value.trim() : undefined
}

function readProviderFields(payload: unknown): ProviderFields {
  const root = asRecord(payload)
  if (!root) {
    return {}
  }
  const output = asRecord(root.output)
  const code = stringField(root.code) ?? stringField(output?.code)
  const message = stringField(root.message) ?? stringField(output?.message)
  const fields: ProviderFields = {}
  if (code) {
    fields.code = code
  }
  if (message) {
    fields.message = message
  }
  return fields
}

function providerSummary(fields: ProviderFields): string {
  const parts: string[] = []
  if (fields.code) {
    parts.push(sanitizeText(fields.code))
  }
  if (fields.message) {
    parts.push(sanitizeText(fields.message))
  }
  return parts.join('：')
}

function appendProvider(base: string, fields: ProviderFields): string {
  const summary = providerSummary(fields)
  return summary.length > 0 ? `${base}：${summary}` : base
}

/** 去掉签名 URL、疑似密钥与控制字符，并限制长度；用于错误与日志文案。 */
function sanitizeText(value: string): string {
  return value
    .replace(/https?:\/\/\S+/gi, '[url]')
    .replace(/sk-[A-Za-z0-9_-]+/g, '[key]')
    .replace(/\s+/g, ' ')
    .trim()
    .slice(0, 200)
}

function httpFailureMessage(status: number, payload: unknown): string {
  const fields = readProviderFields(payload)
  if (status === 401 || status === 403) {
    return '鉴权失败，请检查图像接口密钥'
  }
  if (status === 429) {
    return appendProvider('请求过多，请稍后重试', fields)
  }
  if (status >= 500) {
    return appendProvider('图像服务错误，请稍后重试', fields)
  }
  return appendProvider(`图像请求失败（HTTP ${status}）`, fields)
}
