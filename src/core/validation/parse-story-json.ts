import type { ValidationIssue } from './types'

/**
 * 从模型原始输出中提取单个 JSON 对象（spec §4.3 第 1 条；14 号票决定 2）。
 *
 * 容错顺序：原文 → 剥 Markdown 围栏后的正文 → 第一个 `{` 到最后一个 `}` 的兜底。
 * 只接受普通对象（非数组、非标量）；失败时返回 `JSON_PARSE` 诊断与原始输出，
 * 原始输出截断到 500 字由 13 号票的 `renderRetryBlock` 处理。
 */
export type JsonObject = Record<string, unknown>

export type ParseStoryJsonResult =
  | { readonly ok: true; readonly value: JsonObject }
  | { readonly ok: false; readonly issue: ValidationIssue; readonly rawOutput: string }

const FENCE_PATTERN = /```[ \t]*(?:json)?[ \t]*\r?\n?([\s\S]*?)```/iu

export function parseStoryJson(raw: string): ParseStoryJsonResult {
  const cleaned = raw.replace(/^\uFEFF/u, '').trim()

  for (const candidate of collectCandidates(cleaned)) {
    let parsed: unknown
    try {
      parsed = JSON.parse(candidate)
    } catch {
      continue
    }

    if (isPlainObject(parsed)) {
      return { ok: true, value: parsed }
    }
  }

  return {
    ok: false,
    issue: {
      code: 'JSON_PARSE',
      message: '无法从模型输出中解析出单个 JSON 对象。',
    },
    rawOutput: raw,
  }
}

function collectCandidates(text: string): string[] {
  const fenced = extractFencedBody(text)
  const candidates = [text, fenced, sliceBetweenBraces(text), sliceBetweenBraces(fenced)]

  return [
    ...new Set(
      candidates.filter((candidate): candidate is string => {
        return candidate !== null && candidate.trim().length > 0
      }),
    ),
  ]
}

function extractFencedBody(text: string): string | null {
  const match = FENCE_PATTERN.exec(text)
  return match?.[1]?.trim() ?? null
}

function sliceBetweenBraces(text: string | null): string | null {
  if (text === null) {
    return null
  }

  const first = text.indexOf('{')
  const last = text.lastIndexOf('}')
  return first === -1 || last <= first ? null : text.slice(first, last + 1)
}

function isPlainObject(value: unknown): value is JsonObject {
  return typeof value === 'object' && value !== null && !Array.isArray(value)
}