import { ERROR_CODES, serviceError } from '@core/contracts/errors'
import type { TextClient } from '@core/contracts/ports'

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
export function createTextClient(): TextClient {
  return {
    async complete(request) {
      const endpoint = normalizeBaseUrl(request.baseUrl)
      const response = await fetch(endpoint, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${request.apiKey}`,
        },
        body: JSON.stringify({ model: request.model, messages: request.messages }),
      })
      const payload = await readChatPayload(response)
      return contentFrom(payload)
    },
  }
}

function textApiError(message: string) {
  return serviceError(ERROR_CODES.textApi, message)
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
