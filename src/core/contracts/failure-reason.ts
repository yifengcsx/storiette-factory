import type { ServiceError } from './errors'
import type { FailureReason } from './types'

/**
 * 失败原因映射（spec §5）。
 *
 * `failed` 事件、`story.failed`、`story.illustration.failed` 与 `ai.text.failed`
 * 共用这一枚举与同一套归因规则：stage 优先，其次看错误细节里的 reason/status。
 */
export function failureReasonFor(
  stage: 'text' | 'validation' | 'illustration',
  error: ServiceError,
): FailureReason {
  if (stage === 'validation') {
    return 'validation'
  }

  const detailReason = detailsField(error.details, 'reason')
  if (detailReason === 'timeout' || detailReason === 'network') {
    return detailReason
  }

  const status = detailsField(error.details, 'status')
  if (status === 401 || status === 403) {
    return 'auth'
  }
  if (status === 429) {
    return 'rate_limit'
  }

  // 插图阶段的其余失败统一归 illustration；文本阶段的 5xx/未知归 internal。
  return stage === 'illustration' ? 'illustration' : 'internal'
}

export function detailsField(details: unknown, key: string): unknown {
  if (typeof details !== 'object' || details === null) {
    return undefined
  }
  return (details as Record<string, unknown>)[key]
}
