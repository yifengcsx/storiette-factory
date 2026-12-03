import { ERROR_CODES, serviceError } from '@core/contracts/errors'
import type { ServiceError } from '@core/contracts/errors'
import type { TextClient } from '@core/contracts/ports'
import type { Logger } from '@core/logging/logger'

/** spec §5.1：单次文本请求 120 秒超时。 */
export const DEFAULT_TEXT_TIMEOUT_MS = 120_000

export interface TextClientOptions {
  /** 仅供测试注入短超时；生产缺省 120 秒。 */
  timeoutMs?: number
  /** 只记录事件、模型、状态码与耗时，不记录密钥、请求体或响应体。 */
  logger?: Logger
}

/**
 * 文本接口 Base URL 归一化（spec §5.1）。
 *
 * 视为 API 根：去掉末尾 `/`；已以 `/chat/completions` 结尾则原样保留，
 * 否则拼接 `/chat/completions`；仅接受 `http`/`https`，且不支持查询串与锚点。
 */
export function normalizeBaseUrl(rawBaseUrl: string): string {
  const trimmed = rawBaseUrl.trim()
  if (trimmed.length === 0) {
    throw invalidBaseUrl()
  }

  let url: URL
  try {
    url = new URL(trimmed)
  } catch {
    throw invalidBaseUrl()
  }

  if (url.protocol !== 'http:' && url.protocol !== 'https:') {
    throw invalidBaseUrl()
  }
  if (url.search.length > 0 || url.hash.length > 0) {
    throw invalidBaseUrl()
  }

  const path = url.pathname.replace(/\/+$/, '')
  const endpoint = path.endsWith('/chat/completions') ? path : `${path}/chat/completions`
  return `${url.protocol}//${url.host}${endpoint}`
}

function invalidBaseUrl() {
  return serviceError(ERROR_CODES.invalidInput, 'Base URL 无效，需为 http(s) 地址且不含查询串')
}

interface ChatCompletionPayload {
  choices?: Array<{ message?: { content?: unknown } }>
}

/** OpenAI 兼容文本客户端；密钥逐请求传入，不存实例（spec §5.1）。 */
export function createTextClient(options: TextClientOptions = {}): TextClient {
  const timeoutMs = options.timeoutMs ?? DEFAULT_TEXT_TIMEOUT_MS
  const logger = options.logger
  return {
    async complete(request) {
      const endpoint = normalizeBaseUrl(request.baseUrl)
      if (request.signal?.aborted) {
        throw cancelledError()
      }
      const startedAt = Date.now()
      const controller = new AbortController()
      let timedOut = false
      const timer = setTimeout(() => {
        timedOut = true
        controller.abort()
      }, timeoutMs)
      const abortFromCaller = () => controller.abort()
      request.signal?.addEventListener('abort', abortFromCaller, { once: true })
      try {
        const response = await fetch(endpoint, {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            Authorization: `Bearer ${request.apiKey}`,
          },
          body: JSON.stringify({ model: request.model, messages: request.messages }),
          signal: controller.signal,
        })
        if (request.signal?.aborted) {
          throw cancelledError()
        }
        if (!response.ok) {
          const provider = await readProviderSummary(response, request.apiKey)
          throw httpStatusError(response.status, provider)
        }
        const payload = await readChatPayload(response)
        const content = contentFrom(payload)
        logger?.info('ai.text.completed', {
          model: request.model,
          status: response.status,
          durationMs: Date.now() - startedAt,
        })
        return content
      } catch (error) {
        const failure = normalizeFailure(error, {
          timedOut,
          timeoutMs,
          callerCancelled: request.signal?.aborted ?? false,
        })
        logger?.warn('ai.text.failed', {
          model: request.model,
          code: failure.code,
          status: httpStatusOf(failure),
          durationMs: Date.now() - startedAt,
        })
        throw failure
      } finally {
        clearTimeout(timer)
        request.signal?.removeEventListener('abort', abortFromCaller)
      }
    },
  }
}

function httpStatusOf(error: ServiceError): number | undefined {
  const details = error.details
  if (typeof details !== 'object' || details === null || !('status' in details)) {
    return undefined
  }
  const status = (details as { status?: unknown }).status
  return typeof status === 'number' ? status : undefined
}

interface FailureContext {
  timedOut: boolean
  timeoutMs: number
  callerCancelled: boolean
}

function normalizeFailure(error: unknown, context: FailureContext): ServiceError {
  if (context.callerCancelled) {
    return cancelledError()
  }
  if (isServiceError(error)) {
    return error
  }
  if (context.timedOut) {
    return serviceError(ERROR_CODES.textApi, '等待超时', {
      reason: 'timeout',
      timeoutMs: context.timeoutMs,
    })
  }
  return serviceError(ERROR_CODES.textApi, '网络错误', { reason: 'network' })
}

function isServiceError(value: unknown): value is ServiceError {
  if (typeof value !== 'object' || value === null) {
    return false
  }
  const candidate = value as { code?: unknown; message?: unknown }
  return (
    typeof candidate.code === 'string' &&
    candidate.code.startsWith('E_') &&
    typeof candidate.message === 'string' &&
    candidate.message.length > 0
  )
}

function cancelledError() {
  return serviceError(ERROR_CODES.cancelled, '请求已取消')
}

const PROVIDER_SUMMARY_LIMIT = 200

function textApiError(message: string) {
  return serviceError(ERROR_CODES.textApi, message)
}

function httpStatusError(status: number, provider: string) {
  const details: Record<string, unknown> = { status }
  if (provider.length > 0) {
    details.provider = provider
  }
  if (status === 401 || status === 403) {
    return serviceError(ERROR_CODES.textApi, '鉴权失败', details)
  }
  if (status === 429) {
    return serviceError(ERROR_CODES.textApi, '请求过多', details)
  }
  if (status >= 500) {
    return serviceError(ERROR_CODES.textApi, '服务错误', details)
  }
  const suffix = provider.length > 0 ? `：${provider}` : ''
  return serviceError(ERROR_CODES.textApi, `请求失败（HTTP ${status}）${suffix}`, details)
}

async function readProviderSummary(response: Response, apiKey: string): Promise<string> {
  let body: string
  try {
    body = await response.text()
  } catch {
    return ''
  }
  const redacted = redactSecrets(body, apiKey).replace(/\s+/g, ' ').trim()
  return Array.from(redacted).slice(0, PROVIDER_SUMMARY_LIMIT).join('')
}

function redactSecrets(text: string, apiKey: string): string {
  const withoutKey = apiKey.length > 0 ? text.split(apiKey).join('[redacted]') : text
  return withoutKey
    .replace(/authorization\s*:\s*[^\s,;"']+/gi, '[redacted]')
    .replace(/bearer\s+[^\s,;"']+/gi, '[redacted]')
}

async function readChatPayload(response: Response): Promise<ChatCompletionPayload> {
  try {
    return (await response.json()) as ChatCompletionPayload
  } catch {
    throw textApiError('文本接口响应格式异常')
  }
}

function contentFrom(payload: ChatCompletionPayload): string {
  const content = payload?.choices?.[0]?.message?.content
  if (typeof content !== 'string' || content.trim().length === 0) {
    throw textApiError('文本接口未返回内容')
  }
  return content
}
