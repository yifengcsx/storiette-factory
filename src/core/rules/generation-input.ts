import { ERROR_CODES, serviceError } from '../contracts/errors'
import type { ProtagonistType } from '../contracts/types'
import { THEME_TAGS, type ThemeTagName } from './tags'

/**
 * 生成入参的共享规则（spec §1、§3）。
 *
 * IPC 校验（main）与 StoryService 归一化（core）原先各抄一套方向上限、
 * 去重、25 标签与主角类型三值规则；这里收成一份，错误文案与判定顺序
 * 保持不变。缺省语义由调用方决定：IPC 缺省「不携带」，服务层落默认值。
 */

/** 主题方向最多选 3 个（spec §3）。 */
export const MAX_PREFERRED_TAGS = 3

/** 主角类型中文标签：用户消息行、创作台三选与摘要共用一份（spec §2、§3）。 */
export const PROTAGONIST_TYPE_LABELS: Record<ProtagonistType, string> = {
  any: '不限',
  human: '人类',
  animal: '动物',
}

const THEME_TAG_NAMES = new Set<string>(THEME_TAGS.map((tag) => tag.name))
/** 随机惊喜的主角类型；默认 `any`（spec §3）。 */
const PROTAGONIST_TYPES: readonly ProtagonistType[] = ['any', 'human', 'animal']

/**
 * 主题方向：去重后 1–3 个合法主题标签；空数组视为无方向。
 * 缺省返回 `null`；非数组、未知标签与超限都抛 `E_INVALID_INPUT`。
 */
export function parsePreferredTags(value: unknown): ThemeTagName[] | null {
  if (value === undefined) {
    return null
  }
  if (!Array.isArray(value)) {
    throw invalidInputError('主题方向必须是数组')
  }

  const tags: ThemeTagName[] = []
  for (const item of value) {
    if (typeof item !== 'string' || !THEME_TAG_NAMES.has(item)) {
      throw invalidInputError('主题方向只能从 25 个主题标签里选')
    }
    if (!tags.includes(item as ThemeTagName)) {
      tags.push(item as ThemeTagName)
    }
  }
  if (tags.length > MAX_PREFERRED_TAGS) {
    throw invalidInputError(`主题方向最多选 ${MAX_PREFERRED_TAGS} 个`)
  }
  return tags.length === 0 ? null : tags
}

/**
 * 主角类型三值：合法值原样返回，缺省返回 `undefined`（IPC 不携带，
 * 服务层默认 `any`）；其他值抛 `E_INVALID_INPUT`。
 */
export function parseProtagonistType(value: unknown): ProtagonistType | undefined {
  if (value === undefined) {
    return undefined
  }
  if (typeof value !== 'string' || !(PROTAGONIST_TYPES as readonly string[]).includes(value)) {
    throw invalidInputError('主角类型只能是 any、human 或 animal')
  }
  return value as ProtagonistType
}

function invalidInputError(message: string) {
  return serviceError(ERROR_CODES.invalidInput, message)
}
