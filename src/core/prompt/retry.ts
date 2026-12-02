/**
 * 失败重试的诊断渲染（06 §3.5、§4.3；spec §4.4）。
 *
 * 诊断类型复用 14 号票的 `validation/types`：`code` 为稳定英文规则常量，
 * `path` 为可读位置，`message` 为中文说明。本文件只做文本渲染，不判定规则、
 * 不读取密钥或请求体。为兼容 13 号票的最小诊断，`code` 与 `path` 可选。
 */
import type { ValidationIssue } from '../validation/types'

export type { ValidationIssue }

export interface RenderRetryBlockInput {
  readonly diagnosis: readonly ValidationIssue[]
  /** 仅 JSON 解析失败时提供；按 Unicode 码点截断到前 500 字。 */
  readonly rawOutputExcerpt?: string
}

export const RAW_OUTPUT_EXCERPT_LIMIT = 500

/** 06 §3.5 原文；原用户消息之后追加本块。 */
const RETRY_HEADER = [
  '年龄带 / 模式 / 创作种子或灵感：与上次相同',
  '上次输出未通过校验，请按以下诊断逐条修正后，重新输出完整 JSON（不要解释）：',
].join('\n')

export function renderRetryBlock(input: RenderRetryBlockInput): string {
  const lines = [RETRY_HEADER]

  for (const issue of input.diagnosis) {
    lines.push(`- ${formatIssue(issue)}`)
  }

  const excerpt = truncateToCodePoints(input.rawOutputExcerpt ?? '', RAW_OUTPUT_EXCERPT_LIMIT)
  if (excerpt.length > 0) {
    lines.push(`原始输出（前 ${RAW_OUTPUT_EXCERPT_LIMIT} 字）：`, excerpt)
  }

  return lines.join('\n')
}

function formatIssue(issue: ValidationIssue): string {
  const rule = issue.code ? `[${issue.code}]` : ''
  const location = issue.path ?? ''
  const prefix = rule || location ? `${rule}${rule && location ? ' ' : ''}${location}：` : ''
  const detail =
    issue.detail === undefined || issue.detail === '' ? '' : `（${String(issue.detail)}）`

  return `${prefix}${issue.message}${detail}`
}

function truncateToCodePoints(text: string, limit: number): string {
  const codePoints = Array.from(text)
  return codePoints.length <= limit ? text : codePoints.slice(0, limit).join('')
}
